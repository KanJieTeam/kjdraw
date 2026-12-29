import { openDrawingInspection } from '../../packages/kjdraw-sdk/src/drawing-inspection.js'
import { captureDrawingView } from '../../packages/kjdraw-sdk/src/drawing-image.js'
import { BrowserKjpFileBinding, createKJDrawSDK, getDocumentSnapSettings, getDwgConversionProvenance, KJProjectSession, instantiateKJCoreWasm, createWasmGeometryBackend, registerGeometryBackend, createKJCoreDocumentAuthority, createKJCoreSolidBackend } from '../../packages/kjdraw-sdk/src/index.js'
import { KJCanvasRenderer, aciColor } from '../../packages/kjdraw-sdk/src/canvas-renderer.js'
import { sceneCursor } from '../../packages/kjdraw-sdk/src/snap-scene.js'
import { createDxfPreview } from '../../packages/kjdraw-sdk/src/dxf-preview.js'
import { kjdrawIcon } from '../../packages/kjdraw-sdk/src/theme.js'
import { KJDRAW_LAYOUTS, normalizeWorkbenchLayout } from '../../packages/kjdraw-sdk/src/layout.js'
import { constrainOrthogonalDraftPoint, constrainPolarDraftPoint, createDraftingSession, isDraftPointInput, parseDraftCoordinate } from '../../packages/kjdraw-sdk/src/drafting.js'
import { editEntityGrip } from '../../packages/kjdraw-sdk/src/grips.js'
import { transformEntityPayload } from '../../packages/kjdraw-sdk/src/geometry/transform.js'
import { breakEntityPayloads, editPolylinePayload } from '../../packages/kjdraw-sdk/src/editing.js'
import { createBoundaryEditSession } from '../../packages/kjdraw-sdk/src/boundary-edit.js'
import { KJ_MODIFICATION_DEFINITIONS, getKJInteractiveModificationDefinition, getKJModificationDefinition, buildKJModificationCommand, getKJModificationSelectionCenter, parseKJModificationCommandValues, previewKJModification, validateKJModificationSelection } from '../../packages/kjdraw-sdk/src/modification-controls.js'
import { createSample } from '../../examples/sample.js'
import { createI18n } from './i18n.js'
import { createOutputControls } from './output-controls.js'
import { AGENT_REVISION_COMMAND, createShowcaseRevision, getShowcaseIntent, isShowcaseIntent, registerShowcaseCommand, resolveShowcasePreset } from './agent-showcase.js'
import { createIndustrySamples, INDUSTRY_SAMPLES } from './industry-samples.js'
import { createAgentChat } from './agent-chat.js'
import { persistApprovedRoadRecipe, prepareRoadDrawingContext } from './road-recipes.js'
import { KJDRAW_ALLOWED_HOTKEY_COMMANDS, loadHotkeySettings, resolveHotkey } from './hotkey-settings.js'
import { createHotkeySettingsUI } from './hotkey-settings-ui.js'
import { createPlaygroundDwgProvider } from './dwg-conversion.js'
import { createDwgSettingsUI } from './dwg-settings-ui.js'

const $ = id => document.getElementById(id)
const INITIAL_QUERY = new URLSearchParams(location.search)
const AI_SURFACE=INITIAL_QUERY.get('surface')==='ai'||/\/ai\/(?:index\.html)?$/u.test(location.pathname)
const REQUESTED_SAMPLE_ID=INITIAL_QUERY.get('sample')
const REQUESTED_SPACE=INITIAL_QUERY.get('space')
const SHOWCASE_SPECIMENS=Object.freeze({
  'specimen-editable-entities':'editable-entities',
  'specimen-native-dimensions':'native-dimensions',
  'specimen-bilingual-typography':'bilingual-typography',
  'specimen-a4-print-layout':'a4-print-layout',
  'specimen-dxf-import':'dxf-import',
  'specimen-editing-history':'editing-history',
  'specimen-block-references':'block-references',
})
const i18n = createI18n(AI_SURFACE?'zh':undefined), t = key => i18n.t(key)
const dwgSettingsUI=createDwgSettingsUI({locale:()=>i18n.locale})
let hotkeySettings=loadHotkeySettings()
const hotkeyCommands=new Set(KJDRAW_ALLOWED_HOTKEY_COMMANDS)
const LAYER_LINEWEIGHTS=[-1,0,5,9,13,15,18,20,25,30,35,40,50,53,60,70,80,90,100,106,120,140,158,200,211]
const workbench = document.querySelector('.workbench')
// Keep fitted geometry above the command dock and clear of viewport controls.
const canvas = $('canvas'), canvasRenderer = new KJCanvasRenderer(canvas,{theme:'dark',grid:true,padding:82}), ctx = canvasRenderer.context
const camera = {
  get x(){return canvasRenderer.camera.centerX},set x(value){canvasRenderer.camera.centerX=value},
  get y(){return canvasRenderer.camera.centerY},set y(value){canvasRenderer.camera.centerY=value},
  get scale(){return canvasRenderer.camera.scale},set scale(value){canvasRenderer.camera.scale=value},
}
initializeWorkbenchChrome()
let rendererSelectionKey = ''
const SHOWCASE_DOCUMENT_ID = 'sample-resilient-campus'
const SAMPLE_DESCRIPTORS = Object.freeze([
  { id: SHOWCASE_DOCUMENT_ID, title: 'Resilient energy campus', titleZh: '韧性能源园区', discipline: 'ENERGY' },
  ...INDUSTRY_SAMPLES,
])
let sdk, session, selection = new Set(), tool = 'select', start = null, draft = [], cursor = null, snapEnabled = true, gridEnabled = true, orthoEnabled = false, polarEnabled = false, polarAngle = 45, pendingPlan = null, pan = null, busy = false, authority = null, solidAuthority = null, measurement = null, width = 1, height = 1, lastReceipt = null
let translation = null, dragMove = null, drafting = null, modification = null
let selectionBox = null, gripDrag = null, fence = null, hoveredGrip = null, disposeInteractionDocument = null
let boundaryEdit = null
let snapHit = null
let agentChat = null
let viewportRenderFrame = 0
let outputControls = null
let projectFileBinding = null
const doc = () => sdk.activeDocument
const documentTitle = drawing => {
  const metadata = drawing?.metadata
  if (i18n.locale === 'zh') return metadata?.custom?.titleZh ?? (drawing?.id === SHOWCASE_DOCUMENT_ID ? '韧性能源园区 / 总协调图' : metadata?.title || drawing?.id || '')
  return metadata?.title || drawing?.id || ''
}
const documentDiscipline = drawing => drawing?.metadata?.custom?.discipline ?? (drawing?.id === SHOWCASE_DOCUMENT_ID ? 'ENERGY · STRESS' : 'DRAWING')
const selectedIds = () => [...selection].filter(id => isEditable(doc()?.getObject(id)))
const primarySelection = () => selectedIds().at(-1) ?? null
function replaceSelection(ids = []) { selection = new Set(ids.filter(id => doc()?.getObject(id))) }
const message = text => { $('status').textContent = text }
const point = p => canvasRenderer.worldToScreen(p)
const world = p => canvasRenderer.screenToWorld(p)
function activeSpaceId() {
  const spaces = doc().spaces
  return REQUESTED_SPACE === 'paper' ? spaces.paperSpaceIds[0] ?? spaces.modelSpaceId : spaces.modelSpaceId
}
const visibleEntities = () => doc().listEntities({ ownerId: activeSpaceId() })
const currentIntent = preset => getShowcaseIntent(i18n.locale,preset)
const knownIntent = value => isShowcaseIntent(value)
function setCanonicalIntent({ preserveCustom = false } = {}) {
  if (preserveCustom && $('agent-intent').value.trim() && !knownIntent($('agent-intent').value)) return
  $('agent-intent').value = currentIntent($('agent-preset').value)
}
function rejectPendingPlan() {
  if (!pendingPlan?.envelope?.id || !sdk?.agentPlans) return
  try { if (sdk.agentPlans.get(pendingPlan.envelope.id)?.status === 'active') sdk.agentPlans.reject(pendingPlan.envelope.id, 'playground-state-change') } catch {}
}
function invalidatePlan({ preserveReceipt = false } = {}) {
  rejectPendingPlan(); pendingPlan = null
  $('confirm').disabled = true
  $('plan-state').dataset.state = 'idle'
  $('plan-state').textContent = t('previewHelp')
  $('diff-legend').hidden = true; $('plan-details').hidden = true; $('plan-steps').replaceChildren()
  if ($('canvas-diff')) $('canvas-diff').hidden = true
  if (!preserveReceipt) { lastReceipt = null; $('receipt-panel').hidden = true; $('receipt-timeline').replaceChildren() }
}

function createAgentTask() {
  const preset=resolveShowcasePreset($('agent-intent').value.trim())
  if(!preset)throw new Error(i18n.locale==='zh'?'这个离线演示只识别上面的三个预设场景，请选择一个场景后再试。':'This offline demo recognizes the three listed scenarios. Choose one, then try again.')
  $('agent-preset').value=preset
  try{return {preset,intent:$('agent-intent').value.trim(),arguments:createShowcaseRevision(doc(),preset)}}catch(error){throw new Error(i18n.locale==='zh'?'当前图纸缺少演示目标，或场景已经执行；请撤销或重新加载示例。':'Showcase targets are missing or already applied. Undo or reload the sample.',{cause:error})}
}
function cancelSelectionGestures(){
  const pointerIds=new Set([dragMove?.pointerId,selectionBox?.pointerId,gripDrag?.pointerId].filter(Number.isInteger))
  const wasFence=Boolean(fence)
  dragMove=null;selectionBox=null;gripDrag=null;fence=null;hoveredGrip=null
  if(wasFence&&tool==='fence'){tool='select';for(const button of document.querySelectorAll('[data-tool]')){button.classList.toggle('active',button.dataset.tool==='select');button.setAttribute('aria-pressed',String(button.dataset.tool==='select'))}$('hint').textContent=t('canvasHint')}
  delete workbench.dataset.selectionMode;delete workbench.dataset.grip
  for(const pointerId of pointerIds)if(canvas.hasPointerCapture(pointerId))canvas.releasePointerCapture(pointerId)
}
function cancelInteraction(){
  const pointerIds=new Set([pan?.pointerId].filter(Number.isInteger))
  cancelSelectionGestures()
  cancelBoundaryEdit()
  pan=null;dragMove=null;translation=null;start=null;draft=[];cursor=null;drafting?.session.cancel();drafting=null;modification=null;snapHit=null;delete workbench.dataset.snapMode
  for(const pointerId of pointerIds)if(canvas.hasPointerCapture(pointerId))canvas.releasePointerCapture(pointerId)
}
function setTool(value, { paint = true } = {}) {
  let nextDraft=null
  if(isDraftTool(value)&&sdk?.activeDocument){
    try{const options=drawingOptions(value);nextDraft={session:createDraftingSession(value,options),options,documentId:doc().id,revision:doc().revision}}
    catch(error){message(error.message);$('hint').textContent=error.message;return false}
  }
  cancelInteraction()
  tool = value; start = null; draft = []
  canvas.style.cursor=value==='pan'?'grab':value==='select'?'default':'crosshair'
  for (const b of document.querySelectorAll('[data-tool]')) { b.classList.toggle('active', b.dataset.tool === tool); b.setAttribute('aria-pressed', String(b.dataset.tool === tool)) }
  const measureMode=$('measure-mode')?.value??'distance'
  const measureHint=i18n.locale==='zh'?({distance:'距离：指定两个点',angle:'角度：依次指定顶点、第一射线点和第二射线点',coordinate:'坐标：指定一个点'})[measureMode]:({distance:'DISTANCE: choose two points',angle:'ANGLE: choose the vertex, first ray point, then second ray point',coordinate:'COORDINATE: choose one point'})[measureMode]
  const hints = i18n.locale === 'zh'
    ? { select:'滚轮缩放 · 中键拖动画布 · 单击检查对象', line:'直线：指定起点和终点', polyline:'多段线：依次指定三个顶点', circle:'圆：指定圆心和半径', arc:'圆弧：指定圆心、起点和终点', rectangle:'矩形：指定两个对角点', ellipse:'椭圆：指定中心和长轴端点', polygon:'正多边形：选择构造方式和边数', point:'点：指定位置', xline:'构造线：指定原点和方向', leader:'引线：指定箭头点、转折点和文字位置', text:'文字：指定插入点', measure:measureHint }
    : { select:'Scroll to zoom · middle-drag to pan · click to inspect', line:'LINE: first point, then endpoint', polyline:'POLYLINE: choose three vertices', circle:'CIRCLE: center, then radius', arc:'ARC: center, start, then endpoint', rectangle:'RECTANGLE: choose opposite corners', ellipse:'ELLIPSE: choose center and major-axis endpoint', polygon:'POLYGON: choose construction and side count', point:'POINT: choose a position', xline:'XLINE: choose origin and direction', leader:'LEADER: arrow point, bends, then annotation position', text:'TEXT: choose insertion point', measure:measureHint }
  $('hint').textContent = `${hints[tool] ?? tool.toUpperCase()}${tool === 'select' ? '' : ' · Esc to cancel'}`
  if(value==='pan')$('hint').textContent=t('panHint')
  if(value==='select')$('hint').textContent=t('canvasHint')
  if(value==='fence'){fence={...pointerBinding(),points:[],operation:'replace',initialIds:selectedIds()};$('hint').textContent=t('fenceHint')}
  if(['move','copy'].includes(value)&&sdk?.activeDocument){
    translation={command:value.toUpperCase(),ids:selectedIds(),base:null,documentId:doc().id,revision:doc().revision}
    updateTranslationHint()
  }
  if(nextDraft){drafting=nextDraft;updateDraftHint()}
  updateDraftControls()
  if(paint&&sdk?.activeDocument)render()
}
function isDraftTool(value){return ['line','polyline','circle','arc','ellipse','rectangle','polygon','point','ray','xline','spline','hatch','dimension','leader'].includes(value)}
function drawingOptions(value){
  if(value==='circle'){
    const circleMode=$('circle-mode').value
    if(circleMode!=='tangent-tangent-radius')return {circleMode}
    const entities=selectedIds().map(id=>doc().getObject(id))
    if(entities.length!==2||entities.some(entity=>{const layer=entity?.payload.layerId?doc().getObject(entity.payload.layerId):null;return !entity||!['LINE','CIRCLE','ARC'].includes(entity.type)||entity.ownerId!==doc().spaces.modelSpaceId||entity.payload.visible===false||entity.payload.locked===true||entity.payload.frozen===true||layer?.payload.visible===false||layer?.payload.locked===true||layer?.payload.frozen===true}))throw new Error(i18n.locale==='zh'?'相切圆需要先选择模型空间中的两个可编辑直线、圆或圆弧':'TTR circle requires exactly two selected editable model-space LINE, CIRCLE, or ARC entities')
    return {circleMode,circleRadius:Number($('circle-radius').value),circleTangentReferences:entities.map(entity=>entity.type==='LINE'?{type:'LINE',start:entity.payload.start.slice(0,2),end:entity.payload.end.slice(0,2)}:{type:entity.type,center:entity.payload.center.slice(0,2),radius:entity.payload.radius,...(entity.type==='ARC'?{startAngle:entity.payload.startAngle,endAngle:entity.payload.endAngle}:{})})}
  }
  if(value==='arc')return {arcMode:$('arc-mode').value}
  if(value==='ellipse')return {ellipseMode:$('ellipse-mode').value}
  if(value==='polygon')return {sides:Number($('polygon-sides').value),polygonMode:$('polygon-mode').value}
  if(value==='spline')return {splineDegree:Number($('spline-degree').value)}
  if(value==='dimension'){
    const style=doc().getObject($('dimension-style').value)
    return {dimensionType:$('dimension-type').value,rotation:$('dimension-direction').value==='vertical'?Math.PI/2:0,styleId:style?.id??null,styleName:style?.name??'STANDARD',precision:Number($('dimension-precision').value),overallScale:Number($('dimension-scale').value),textHeight:Number($('dimension-height').value),textOverride:$('dimension-text-override').value||null}
  }
  if(value==='leader')return {leaderText:$('leader-text').value,textHeight:Number($('leader-height').value),styleId:$('leader-style').value,leaderWidth:$('leader-width').value?Number($('leader-width').value):null,leaderRotation:Number($('leader-rotation').value)*Math.PI/180,leaderAttachmentPoint:Number($('leader-attachment').value),arrowEnabled:$('leader-arrow').checked}
  if(value==='hatch')return {patternName:$('hatch-pattern').value,patternScale:Number($('hatch-scale').value),solid:$('hatch-pattern').value==='SOLID'}
  return {}
}
function updateDraftControls(){
  const container=$('draft-options');if(!container)return
  container.hidden=!isDraftTool(tool)
  if(isDraftTool(tool))$('drawing-tool').value=tool
  for(const field of container.querySelectorAll('[data-draft-tools]'))field.hidden=!field.dataset.draftTools.split(' ').includes(tool)
  const state=drafting?.session.state
  for(const input of container.querySelectorAll('input,select,textarea'))input.dataset.previousValue=input.type==='checkbox'?String(input.checked):input.value
  $('finish-draft').disabled=!state?.canFinish;$('close-draft').disabled=!state?.canClose;$('undo-draft-point').disabled=!state?.points.length
  syncAnnotationFillControls()
}
function selectedHatchContext(){
  if(!sdk?.activeDocument)return null
  const entities=selectedIds().map(id=>doc().getObject(id)).filter(entity=>entity?.kind==='entity'),hatches=entities.filter(entity=>entity.type==='HATCH')
  return hatches.length===1?{hatch:hatches[0],sourceIds:entities.filter(entity=>entity.id!==hatches[0].id).map(entity=>entity.id)}:null
}
function syncAnnotationFillControls(){
  const annotation=$('annotation-tool'),fill=$('fill-tool')
  if(annotation){
    if(tool==='text')annotation.value='text'
    else if(tool==='leader')annotation.value='leader'
    else if(tool==='dimension')annotation.value=({ALIGNED:'aligned',ROTATED:'linear',ANGULAR_3_POINT:'angular',RADIUS:'radius',DIAMETER:'diameter'})[$('dimension-type').value]??''
    else annotation.value=''
  }
  if(fill){
    const edit=fill.querySelector('option[value="edit"]');if(edit)edit.disabled=!selectedHatchContext()
    fill.value=tool==='hatch'?$('hatch-pattern').value:''
  }
}
function updateDraftHint(){
  if(!drafting)return
  const roles={start:['Start point','起点'],end:['Endpoint','终点'],vertex:['Next vertex','下一顶点'],position:['Position','位置'],origin:['Origin','原点'],directionPoint:['Direction point','方向点'],center:['Center','圆心 / 中心'],radiusPoint:['Radius point (or enter radius)','半径点（也可输入半径）'],diameterPoint1:['First diameter endpoint','直径起点'],diameterPoint2:['Opposite diameter endpoint','直径终点'],throughPoint:['Point on curve','曲线上一点'],solutionPoint:['Pick near the required tangent-circle solution','在所需相切圆解附近指定一点'],majorAxisPoint:['Major-axis endpoint','长轴端点'],minorAxisPoint:['Minor-axis distance','短轴距离'],ellipseArcStart:['Elliptical-arc start direction','椭圆弧起点方向'],ellipseArcEnd:['Elliptical-arc end direction (counter-clockwise)','椭圆弧终点方向（逆时针）'],polygonVertex:['Vertex on circumcircle','外接圆上的顶点'],polygonSideMidpoint:['Side midpoint on incircle','内切圆上的边中点'],edgeStart:['First edge endpoint','边的第一端点'],edgeEnd:['Second edge endpoint','边的第二端点'],firstCorner:['First corner','第一角点'],oppositeCorner:['Opposite corner','对角点'],controlPoint:['Next control point','下一控制点'],boundaryPoint:['Boundary vertex','填充边界顶点'],extensionOrigin1:['First measured point','第一测量点'],extensionOrigin2:['Second measured point','第二测量点'],placement:['Dimension line position','尺寸线位置'],oppositePoint:['Opposite diameter point','直径对侧点'],pointOnCircle:['Point on circle','圆上一点'],angleVertex:['Three-point angle 1/4: vertex → first ray → second ray → arc position','三点角度 1/4：顶点 → 第一射线点 → 第二射线点 → 弧位置'],firstRayPoint:['2/4: point on first ray','2/4：第一条射线上的点'],secondRayPoint:['3/4: point on second ray','3/4：第二条射线上的点'],angularPlacement:['4/4: place angle arc; opposite sector gives reflex angle','4/4：指定角度弧位置；另一角域可标注反角'],arrowPoint:['Arrow point','箭头点'],leaderVertex:['Next bend or annotation position','下一转折点或文字位置']}
  const state=drafting.session.state,role=roles[state.nextPoint]??[state.nextPoint??'',state.nextPoint??'']
  $('hint').textContent=`${tool.toUpperCase()} · ${role[i18n.locale==='zh'?1:0]} · ${state.points.length} ${i18n.locale==='zh'?'点':'points'} · x,y / @dx,dy / @distance<angle / ${i18n.locale==='zh'?'距离 / 距离<角度 / <角度':'distance / distance<angle / <angle'}${state.canFinish?' · Enter / FINISH':''}${state.canClose?' · C / CLOSE':''} · U / BACK · Esc / CANCEL`
  message($('hint').textContent);updateDraftControls()
}
async function applyDraftInput(value,{coordinate=false,finish=false,close=false}={}){
  const task=drafting;if(!task)return
  if(doc().id!==task.documentId||doc().revision!==task.revision){setTool('select');throw new Error(t('drawingChanged'))}
  let spec
  const previousPoints=task.session.points
  if(close)spec=task.session.close()
  else if(finish)spec=task.session.finish()
  else if(coordinate)spec=task.session.addInput(value,cursor??undefined)
  else spec=task.session.addPoint(value)
  start=task.session.points.at(-1)??null
  cursor=start
  if(spec){
    try{await execute(spec.type==='LEADER'?'LEADER':'CREATE',spec.type==='LEADER'?spec.payload:spec,{expectedRevision:task.revision})}
    catch(error){task.session=createDraftingSession(task.session.tool,task.options);for(const p of previousPoints)task.session.addPoint(p);start=task.session.points.at(-1)??null;updateDraftHint();render();throw error}
    const currentTool=tool;setTool(currentTool);refresh()
  }
  else {updateDraftHint();render()}
}
function undoDraftPoint(){drafting?.session.undoPoint();start=drafting?.session.points.at(-1)??null;updateDraftHint();render()}
function updateTranslationHint(){
  if(!translation)return
  const text=t(!translation.ids.length?'moveChoose':translation.base?'moveTarget':'moveBase')
  $('hint').textContent=`${t(tool)} · ${text} · Esc`;message($('hint').textContent)
}
function translationValid(value){return value&&doc().id===value.documentId&&doc().revision===value.revision&&value.ids.every(id=>doc().getObject(id))}
async function commitTranslation(value,target){
  if(!translationValid(value))throw new Error(t('drawingChanged'))
  const dx=target[0]-value.base[0],dy=target[1]-value.base[1]
  if(Math.hypot(dx,dy)<1e-10){setTool('select');return}
  const receipt=await execute(value.command,{ids:value.ids,dx,dy},{expectedRevision:value.revision})
  if(value.command==='COPY')replaceSelection(receipt.result.map(row=>row.id))
  setTool('select');refresh()
}
function isVisible(entity) { if (!entity || entity.payload?.visible === false) return false; const p = doc().getObject(entity.payload?.layerId)?.payload; return p?.visible !== false && p?.frozen !== true }
function isEditable(entity){return Boolean(entity&&entity.ownerId===activeSpaceId()&&isVisible(entity)&&entity.payload?.locked!==true&&entity.payload?.frozen!==true&&doc().getObject(entity.payload?.layerId)?.payload.locked!==true)}
function pointerView(){const rect=canvas.getBoundingClientRect();return [camera.x,camera.y,camera.scale,rect.left,rect.top,rect.width,rect.height]}
function pointerBinding(){return {document:doc(),documentId:doc().id,revision:doc().revision,view:pointerView()}}
function pointerBindingValid(binding){const view=pointerView();return Boolean(binding&&doc()===binding.document&&doc().revision===binding.revision&&binding.view.every((value,index)=>Math.abs(value-view[index])<1e-7))}
function selectionOperation(event){return event.ctrlKey||event.metaKey?'remove':event.shiftKey?'add':'replace'}
function applySelection(ids,operation,initialIds=selectedIds()){
  replaceSelection(operation==='add'?[...new Set([...initialIds,...ids])]:operation==='remove'?initialIds.filter(id=>!ids.includes(id)):ids)
  selectSidePanel('properties');refresh();message(`${selectedIds().length} ${t('selected')}`)
}
function finishFence(){
  const task=fence;if(!task)return
  if(!pointerBindingValid(task)){setTool('select');message(t('interactionChanged'));return}
  if(task.points.length<2){message(t('fenceHint'));return}
  const ids=canvasRenderer.selectFence(task.points)
  setTool('select');applySelection(ids,task.operation,task.initialIds)
}
// Transient and committed geometry share the public renderer.
function drawOverlayEntity(entity, color, offset = [0,0]) {
  canvasRenderer.drawPreview([entity],color,offset)
}
function modificationPreviewObjects(task){
  const objects=[]
  for(const id of task.ids){const entity=doc().getObject(id);if(!entity)continue;objects.push(entity);const layer=doc().getObject(entity.payload?.layerId);if(layer)objects.push(layer)}
  return objects
}
function drawSnapMarker(ctx){
  if(snapHit){
    const [x,y]=point(snapHit.point),label=t(`snap_${snapHit.mode}`)
    ctx.save();ctx.strokeStyle='#bdf878';ctx.fillStyle='#bdf878';ctx.lineWidth=2;ctx.strokeRect(x-5,y-5,10,10);ctx.font='12px system-ui, sans-serif';ctx.fillText(label,x+10,y-8);ctx.restore()
  }
}

// Pointer feedback has its own surface. Keep committed geometry, grips,
// review overlays and exports on their existing drawing paths.
let pointerSurface=null, paintedReport=null
function clearPointerSurface(){
  if(!pointerSurface||pointerSurface.canvas.hidden)return
  const layer=pointerSurface.canvas
  pointerSurface.setTransform(1,0,0,1,0,0)
  pointerSurface.clearRect(0,0,layer.width,layer.height)
  layer.hidden=true
}
function paintPointer(){
  if(viewportRenderFrame||canvasRenderer.document!==doc()||canvasRenderer.report.total<4096||
      selection.size||dragMove||selectionBox||gripDrag||boundaryEdit||modification||
      fence||translation||pendingPlan||agentChat?.preview||dxfRead)return false
  const draft=drafting?.session.preview(cursor??undefined)
  const guide=!drafting&&start&&cursor?{type:'LINE',payload:{start,end:cursor}}:null
  clearPointerSurface()
  if(!draft&&!guide&&!snapHit)return true
  if(!pointerSurface){
    const layer=document.createElement('canvas')
    layer.className='pointer-overlay'
    layer.setAttribute('aria-hidden','true')
    pointerSurface=layer.getContext('2d')
    if(!pointerSurface)return false
    canvas.after(layer)
  }
  const layer=pointerSurface.canvas
  if(layer.width!==canvas.width)layer.width=canvas.width
  if(layer.height!==canvas.height)layer.height=canvas.height
  layer.hidden=false
  const ratio=canvas.width/Math.max(1,canvasRenderer.report.width)
  pointerSurface.setTransform(ratio,0,0,ratio,0,0)
  if(draft)canvasRenderer.drawPreview([draft],'#77a7ff',[0,0],[],pointerSurface)
  if(guide)canvasRenderer.drawPreview([guide],'#bdf878',[0,0],[],pointerSurface)
  drawSnapMarker(pointerSurface)
  return true
}
function render({ scenePainted = false, fitOnOpen = false } = {}) {
  if(viewportRenderFrame){cancelAnimationFrame(viewportRenderFrame);viewportRenderFrame=0}
  if(!sdk?.activeDocument)return
  if(boundaryEdit&&boundaryEdit.session.state.phase!=='applying'&&!boundaryEdit.session.isCurrent())cancelBoundaryEdit({announce:true})
  let rendered=scenePainted
  if(canvasRenderer.document!==doc()){
    disposeInteractionDocument?.();cancelSelectionGestures()
    const spaceId=activeSpaceId()===doc().spaces.modelSpaceId?null:activeSpaceId()
    canvasRenderer.setDocument(doc(),{spaceId,fit:fitOnOpen})
    rendererSelectionKey='';rendered=true
    const drawing=doc();disposeInteractionDocument=drawing.on('document:change',()=>{
      if(doc()!==drawing)return
      if(boundaryEdit&&boundaryEdit.session.state.phase!=='applying'&&!boundaryEdit.session.isCurrent())cancelBoundaryEdit({announce:true})
      if(selectionBox||gripDrag||dragMove||fence){cancelSelectionGestures();message(t('interactionChanged'))}
      // The renderer subscribes first and has painted this revision already.
      replaceSelection(selectedIds());render({scenePainted:true})
    })
  }else if(fitOnOpen){canvasRenderer.fit();rendered=true}
  if([selectionBox,gripDrag,dragMove,fence].some(binding=>binding&&!pointerBindingValid(binding))){cancelSelectionGestures();message(t('interactionChanged'))}
  if(canvasRenderer.grid!==gridEnabled){canvasRenderer.setGrid(gridEnabled);rendered=true}
  const renderedSelection=boundaryEdit?boundaryEdit.session.state.boundaryIds.filter(id=>isVisible(doc().getObject(id))):selectedIds()
  const selectionKey=[...renderedSelection].sort().join('|')
  if(selectionKey!==rendererSelectionKey){canvasRenderer.setSelection(renderedSelection);rendererSelectionKey=selectionKey;rendered=true}
  if(!rendered)canvasRenderer.render()
  let hatchWarning=document.querySelector('[data-hatch-warning]')
  if(!hatchWarning){hatchWarning=document.createElement('span');hatchWarning.dataset.hatchWarning='';hatchWarning.setAttribute('role','status');document.querySelector('.statusbar').prepend(hatchWarning)}
  const denseHatches=canvasRenderer.report.hatchDiagnostics?.filter(item=>item.reason==='budget').length??0
  hatchWarning.hidden=!denseHatches
  if(denseHatches)hatchWarning.textContent=i18n.locale==='zh'?`${denseHatches} 个填充仅部分显示，请放大查看。`:`${denseHatches} hatches partially displayed; zoom in to inspect.`
  if(pendingPlan){
    const entities=visibleEntities()
    const args=pendingPlan.envelope.arguments,deleted=new Set(args.deleteIds),moved=new Set(args.moveIds)
    for(const entity of entities)if(deleted.has(entity.id))drawOverlayEntity(entity,'#ff7077')
    for(const entity of entities)if(moved.has(entity.id))drawOverlayEntity(entity,'#ffc766',[args.dx,args.dy])
    for(const spec of args.additions)drawOverlayEntity({id:`preview-${spec.type}`,type:spec.type,payload:spec.payload},'#6ce6a5')
  }
  const moving=dragMove?.started?{...dragMove,command:'MOVE',base:dragMove.worldStart}:translation
  if(moving?.base&&cursor&&translationValid(moving)){
    const offset=[cursor[0]-moving.base[0],cursor[1]-moving.base[1]]
    for(const id of moving.ids)drawOverlayEntity(doc().getObject(id),'#77a7ff',offset)
    const [sx,sy]=point(moving.base),[ex,ey]=point(cursor)
    ctx.save();ctx.strokeStyle='#77a7ff';ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(sx,sy);ctx.lineTo(ex,ey);ctx.stroke();ctx.restore()
  }
  const transient=paintPointer()
  if(!transient)clearPointerSurface()
  if(!transient&&drafting){const preview=drafting.session.preview(cursor??undefined);if(preview)drawOverlayEntity(preview,'#77a7ff')}
  if(modification){
    const points=[...modification.points];if(cursor&&points.length<modification.definition.pointKeys.length)points.push(cursor)
    try{
      if(['PEDIT','BREAK'].includes(modification.definition.command)&&cursor&&translationValid(modification)){
        const request=buildKJModificationCommand(modification.definition.id,{ids:modification.ids,values:modification.values,points,selectionCenter:modification.selectionCenter}),target=doc().getObject(modification.ids[0])
        if(target){const directPreview=modification.definition.command==='PEDIT'?[{type:target.type,payload:editPolylinePayload(target,request.arguments)}]:breakEntityPayloads(target,request.arguments);for(const entity of directPreview)drawOverlayEntity(entity,'#77a7ff');workbench.dataset.modificationPreviewCount=String(directPreview.length)}
        else workbench.dataset.modificationPreviewCount='0'
        workbench.dataset.modificationPreviewOmitted='0'
      }else{
        const preview=points.length===modification.definition.pointKeys.length?previewKJModification(modification.definition.id,{ids:modification.ids,values:modification.values,points,selectionCenter:modification.selectionCenter},modificationPreviewObjects(modification)):null
        workbench.dataset.modificationPreviewCount=String(preview?.after.length??0);workbench.dataset.modificationPreviewOmitted=String(preview?.omittedCount??0)
        if(preview?.before.length)canvasRenderer.drawPreview(preview.before,'#ff7077')
        if(preview?.after.length)canvasRenderer.drawPreview(preview.after,'#77a7ff')
      }
    }catch{workbench.dataset.modificationPreviewCount='0';workbench.dataset.modificationPreviewOmitted='0'}
  }else{delete workbench.dataset.modificationPreviewCount;delete workbench.dataset.modificationPreviewOmitted}
  if(agentChat?.preview){canvasRenderer.drawPreview(agentChat.preview.before,'#e6a04b');canvasRenderer.drawPreview(agentChat.preview.after,'#77a7ff',[0,0],agentChat.preview.resources)}
  if(!transient&&!drafting&&start&&cursor){
    drawOverlayEntity({type:'LINE',payload:{start,end:cursor}},'#bdf878')
  }
  if(gripDrag?.preview)drawOverlayEntity(gripDrag.preview,'#77a7ff')
  workbench.dataset.boundaryPreviewCount=String(boundaryEdit?.preview?.pieces.length??0)
  if(boundaryEdit?.preview){const target=doc().getObject(boundaryEdit.preview.targetId);if(target)drawOverlayEntity(target,'#ff7077');for(const piece of boundaryEdit.preview.pieces)drawOverlayEntity(piece,'#77a7ff')}
  if(!boundaryEdit&&tool==='select'&&selectedIds().length===1&&!selectionBox&&!dragMove?.started)canvasRenderer.drawGrips(hoveredGrip??undefined)
  if(selectionBox){
    const a=selectionBox.start,b=selectionBox.current,crossing=b[0]<a[0]
    workbench.dataset.selectionMode=crossing?'crossing':'window'
    ctx.save();ctx.fillStyle=crossing?'#34d39922':'#60a5fa22';ctx.strokeStyle=crossing?'#34d399':'#60a5fa';ctx.lineWidth=1;ctx.setLineDash(crossing?[5,4]:[])
    ctx.fillRect(Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]));ctx.strokeRect(Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]));ctx.restore()
  }
  if(fence?.points.length){ctx.save();ctx.strokeStyle='#34d399';ctx.setLineDash([5,4]);ctx.beginPath();for(const [index,p] of [...fence.points,...(cursor?[point(cursor)]:[])].entries())index?ctx.lineTo(...p):ctx.moveTo(...p);ctx.stroke();ctx.restore()}
  if(!transient)drawSnapMarker(ctx)
  paintedReport=canvasRenderer.report
}
function scheduleViewportRender(){if(!viewportRenderFrame)viewportRenderFrame=requestAnimationFrame(()=>{viewportRenderFrame=0;render()})}
function resize(automatic=false) {
  const rect = canvas.getBoundingClientRect();width=rect.width;height=rect.height
  if([selectionBox,gripDrag,dragMove,fence].some(binding=>binding&&!pointerBindingValid(binding)))cancelSelectionGestures()
  if(automatic===true){
    canvasRenderer.resizeIfNeeded(width,height)
    if(paintedReport===canvasRenderer.report)return
  }else canvasRenderer.resize(width,height)
  render({scenePainted:true})
}
function fit(){cancelSelectionGestures();canvasRenderer.fit();render({scenePainted:true})}
function previewAgentDrawing(view){
  const reviewing=Boolean(agentChat?.preview)
  // Context changes also send an empty preview when there was no proposal.
  if(!reviewing&&!document.body.classList.contains('proposal-review'))return
  document.body.classList.toggle('proposal-review',reviewing)
  canvasRenderer.setBackground(reviewing?'#111a22':null)
  canvasRenderer.setGrid(reviewing?true:gridEnabled)
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    resize()
    const bounds=view?.bounds
    if(agentChat?.preview&&Array.isArray(bounds)&&bounds.length===4&&bounds.every(Number.isFinite)&&bounds[2]>bounds[0]&&bounds[3]>bounds[1]){
      cancelSelectionGestures()
      canvasRenderer.panBy(0,0)
      camera.x=bounds[0]+(bounds[2]-bounds[0])/2;camera.y=bounds[1]+(bounds[3]-bounds[1])/2
      camera.scale=Math.max(1e-7,Math.min(1e7,Math.max(1,width-164)/(bounds[2]-bounds[0]),Math.max(1,height-164)/(bounds[3]-bounds[1])))
    }else if(agentChat?.preview){
      // Generic transforms do not carry compiler evidence bounds. Refit the
      // source and widen the review camera so a rotated/scaled proposal that
      // moves beyond the original extent remains visibly reviewable.
      cancelSelectionGestures();canvasRenderer.fit();canvasRenderer.zoomAt(.35,undefined,{render:false})
    }
    render()
  }))
}
function renderAgentProposalPreview(target,preview,bounds){
  const renderer=new KJCanvasRenderer(target,{document:doc(),theme:'light',grid:false,background:'#ffffff',pixelRatio:1,padding:38})
  try{
    renderer.resize(720,420)
    if(Array.isArray(bounds)&&bounds.length===4&&bounds.every(Number.isFinite)&&bounds[2]>bounds[0]&&bounds[3]>bounds[1]){
      renderer.camera.centerX=(bounds[0]+bounds[2])/2;renderer.camera.centerY=(bounds[1]+bounds[3])/2
      renderer.camera.scale=Math.max(1e-7,Math.min(1e7,Math.min(644/(bounds[2]-bounds[0]),344/(bounds[3]-bounds[1]))))
    }else renderer.fit()
    const report=renderer.render()
    if(preview.before.length)renderer.drawPreview(preview.before,'#d97706',[0,0],preview.resources)
    if(preview.after.length)renderer.drawPreview(preview.after,'#2563eb',[0,0],preview.resources)
    return report
  }finally{renderer.dispose()}
}
function setAiEditorOpen(open){
  if(!AI_SURFACE)return
  document.body.classList.toggle('ai-editor-open',open)
  requestAnimationFrame(()=>requestAnimationFrame(()=>{resize();if(open)previewAgentDrawing()}))
}
function focusRegion([x0,y0,x1,y1]){camera.x=(x0+x1)/2;camera.y=(y0+y1)/2;camera.scale=Math.max(.00001,Math.min((width-90)/Math.max(1,x1-x0),(height-110)/Math.max(1,y1-y0)));render()}
function field(container,label,value) { const row=document.createElement('div');row.className='kv';const k=document.createElement('span'),v=document.createElement('b');k.textContent=label;v.textContent=String(value);row.append(k,v);container.append(row) }
function populateSampleSelector() {
  const select=$('sample-select'),active=doc()?.id
  select.replaceChildren()
  for(const drawing of session?.documents.values()??[]){
    const sample=SAMPLE_DESCRIPTORS.find(sample=>sample.id===drawing.id)
    const option=document.createElement('option');option.value=drawing.id;option.textContent=sample?(i18n.locale==='zh'?sample.titleZh:sample.title):documentTitle(drawing);option.selected=drawing.id===active;select.append(option)
  }
  select.hidden=!select.options.length
}
function syncAgentAvailability() {
  agentChat?.syncContext()
  const available=doc()?.id===SHOWCASE_DOCUMENT_ID
  document.querySelector('[data-panel-view="agent"]').classList.toggle('unavailable',!available)
  $('open-agent-sample').hidden=available
  for(const id of ['agent-preset','agent-intent','plan'])$(id).disabled=!available
  if(!available){$('confirm').disabled=true;$('plan-state').dataset.state='idle';$('plan-state').textContent=t('agentSampleRequired')}
}
function busyNotice(){const text=i18n.locale==='zh'?'正在完成上一项操作，请稍候再试。':'Finishing the current operation. Please wait and try again.';message(text);$('hint').textContent=text;workbench.dataset.lastError=text;return false}
function activateDrawing(id,{announce=true,allowBusy=false}={}) {
  if(!session?.documents.has(id))return
  if(busy&&!allowBusy){if(session.activeDocumentId)$('sample-select').value=session.activeDocumentId;return busyNotice()}
  setTool('select')
  session.setActiveDocument(id);replaceSelection();measurement=null;invalidatePlan()
  if(SAMPLE_DESCRIPTORS.some(sample=>sample.id===id)){
    const url=new URL(location.href)
    url.searchParams.set('sample',id)
    history.replaceState(null,'',url)
  }
  const title=documentTitle(doc()),discipline=documentDiscipline(doc())
  $('drawing-title').textContent=title;$('top-file-name').textContent=title;$('drawing-discipline').textContent=`${discipline} · 2D`;$('sample-discipline').textContent=discipline
  populateSampleSelector();refresh();fit()
  if(announce)message(`${i18n.locale==='zh'?'当前图纸':'Active drawing'} · ${title}`)
}
function renderMeasurement(container,value) {
  const output=document.createElement('section');output.className='measure-result'
  const heading=document.createElement('b');heading.textContent=i18n.locale==='zh'?'测量结果':'Measurement';output.append(heading)
  for(const row of value.rows){const item=document.createElement('div'),label=document.createElement('span'),result=document.createElement('strong');label.textContent=row.label;result.textContent=row.value;item.append(label,result);output.append(item)}
  const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent=i18n.locale==='zh'?'查看数据':'View data';pre.textContent=JSON.stringify(value.raw,null,2);details.append(summary,pre);output.append(details);container.append(output)
}
function syncDimensionStyleControl(){
  const select=$('dimension-style');if(!select||!sdk?.activeDocument)return
  const table=doc().getTable('dimensionStyles'),previous=select.value
  select.replaceChildren(...table.records.map(record=>new Option(record.name??'STANDARD',record.id)))
  select.value=table.records.some(record=>record.id===previous)?previous:table.currentId??table.records[0]?.id??''
}
function syncTextStyleControls(){
  const select=$('leader-style');if(!select||!sdk?.activeDocument)return
  const table=doc().getTable('textStyles'),previous=select.value
  select.replaceChildren(...table.records.map(record=>new Option(record.name??'STANDARD',record.id)))
  select.value=table.records.some(record=>record.id===previous)?previous:table.currentId??table.records[0]?.id??''
}
function useDimensionStyle(record){
  if(!record)return
  $('dimension-style').value=record.id
  $('dimension-precision').value=String(record.payload.decimalPlaces??2)
  $('dimension-scale').value=String(record.payload.overallScale??1)
  $('dimension-height').value=String(record.payload.textHeight??2.5)
}
async function manageDimensionStyles(){
  const zh=i18n.locale==='zh',table=doc().getTable('dimensionStyles'),records=table.records
  const choice=await requestLocalCommand({title:zh?'标注样式':'Dimension styles',description:zh?'创建、编辑或设为当前样式。旧标注继续引用原样式。':'Create, edit, or activate a style. Existing dimensions keep their original style reference.',fields:[
    {name:'operation',label:zh?'操作':'Operation',value:'create',options:[['create',zh?'新建样式':'Create style'],['update',zh?'编辑样式':'Edit style'],['set-current',zh?'设为当前':'Set current']]},
    {name:'id',label:zh?'已有样式':'Existing style',value:table.currentId??records[0]?.id??'',options:records.map(record=>[record.id,`${record.name}${record.id===table.currentId?(zh?' · 当前':' · Current'):''}`])},
  ]})
  if(!choice)return
  const record=records.find(candidate=>candidate.id===choice.id)
  if(choice.operation==='set-current'){
    if(!record)throw new Error(zh?'请选择已有标注样式':'Select an existing dimension style')
    await execute('DIMSTYLE',{operation:'set-current',id:record.id});useDimensionStyle(record);return
  }
  if(choice.operation==='update'&&!record)throw new Error(zh?'请选择已有标注样式':'Select an existing dimension style')
  const payload=record?.payload??{}
  const values=await requestLocalCommand({title:choice.operation==='create'?(zh?'新建标注样式':'Create dimension style'):(zh?'编辑标注样式':'Edit dimension style'),fields:[
    {name:'name',label:zh?'样式名称':'Style name',value:record?.name??`DIMSTYLE-${records.length+1}`},
    {name:'precision',label:zh?'精度':'Precision',type:'number',value:payload.decimalPlaces??2,min:0,max:8,step:1},
    {name:'overallScale',label:zh?'全局比例':'Overall scale',type:'number',value:payload.overallScale??1,min:Number.EPSILON,max:1e12,step:'any'},
    {name:'textHeight',label:zh?'文字高度':'Text height',type:'number',value:payload.textHeight??2.5,min:Number.EPSILON,max:1e12,step:'any'},
    {name:'arrowSize',label:zh?'箭头大小':'Arrow size',type:'number',value:payload.arrowSize??2.5,min:Number.EPSILON,max:1e12,step:'any'},
    {name:'extensionOffset',label:zh?'尺寸界线偏移':'Extension-line offset',type:'number',value:payload.extensionOffset??.625,min:0,max:1e12,step:'any'},
    {name:'extensionBeyond',label:zh?'尺寸界线超出量':'Extension beyond dimension line',type:'number',value:payload.extensionBeyond??1.25,min:0,max:1e12,step:'any'},
    {name:'current',label:zh?'保存后设为当前':'Set current after saving',type:'checkbox',value:record?.id===table.currentId,required:false},
  ]})
  if(!values)return
  const {name,current,...properties}=values
  await execute('DIMSTYLE',choice.operation==='create'?{operation:'create',name,properties,current}:{operation:'update',id:record.id,newName:name,properties,current})
  const saved=choice.operation==='create'?doc().getTable('dimensionStyles').records.find(candidate=>candidate.name===name):doc().getObject(record.id)
  if(current)useDimensionStyle(saved)
}
async function manageTextStyles(){
  const zh=i18n.locale==='zh',table=doc().getTable('textStyles'),records=table.records
  const choice=await requestLocalCommand({title:zh?'文字样式':'Text styles',description:zh?'字体文件仅作为本地引用写入 CAD，不会伪装成嵌入字体。':'Font files remain local CAD references and are never presented as embedded fonts.',fields:[
    {name:'operation',label:zh?'操作':'Operation',value:'create',options:[['create',zh?'新建样式':'Create style'],['update',zh?'编辑样式':'Edit style'],['set-current',zh?'设为当前':'Set current']]},
    {name:'id',label:zh?'已有样式':'Existing style',value:table.currentId??records[0]?.id??'',options:records.map(record=>[record.id,`${record.name}${record.id===table.currentId?(zh?' · 当前':' · Current'):''}`])},
  ]})
  if(!choice)return
  const record=records.find(candidate=>candidate.id===choice.id)
  if(choice.operation==='set-current'){
    if(!record)throw new Error(zh?'请选择已有文字样式':'Select an existing text style')
    await execute('TEXTSTYLE',{operation:'set-current',id:record.id});syncTextStyleControls();return
  }
  if(choice.operation==='update'&&!record)throw new Error(zh?'请选择已有文字样式':'Select an existing text style')
  const payload=record?.payload??{}
  const values=await requestLocalCommand({title:choice.operation==='create'?(zh?'新建文字样式':'Create text style'):(zh?'编辑文字样式':'Edit text style'),fields:[
    {name:'name',label:zh?'样式名称':'Style name',value:record?.name??`TEXTSTYLE-${records.length+1}`},
    {name:'fontFamily',label:zh?'字体族 / 回退名称':'Font family / fallback name',value:payload.fontFamily??'sans-serif'},
    {name:'fontFile',label:zh?'本地字体文件引用':'Local font file reference',value:payload.fontFile??'',required:false},
    {name:'bigFontFile',label:zh?'大字体文件引用':'Big-font file reference',value:payload.bigFontFile??'',required:false},
    {name:'fixedHeight',label:zh?'固定高度（0 表示按对象）':'Fixed height (0 = per object)',type:'number',value:payload.fixedHeight??0,min:0,max:1e12,step:'any'},
    {name:'widthFactor',label:zh?'宽度系数':'Width factor',type:'number',value:payload.widthFactor??1,min:Number.EPSILON,max:1e12,step:'any'},
    {name:'obliqueDegrees',label:zh?'倾斜角（度）':'Oblique angle (degrees)',type:'number',value:Number(payload.obliqueAngle??0)*180/Math.PI,min:-89.999999,max:89.999999,step:'any'},
    {name:'current',label:zh?'保存后设为当前':'Set current after saving',type:'checkbox',value:record?.id===table.currentId,required:false},
  ]})
  if(!values)return
  const {name,current,obliqueDegrees,...properties}=values;properties.fontFile=properties.fontFile.trim()||null;properties.bigFontFile=properties.bigFontFile.trim()||null;properties.obliqueAngle=Number(obliqueDegrees)*Math.PI/180
  await execute('TEXTSTYLE',choice.operation==='create'?{operation:'create',name,properties,current}:{operation:'update',id:record.id,newName:name,properties,current})
  syncTextStyleControls()
}
function refresh({ fitOnOpen = false } = {}) {
  outputControls?.sync()
  syncBlockInsertControl()
  syncDimensionStyleControl()
  syncTextStyleControls()
  const spaces=doc().spaces,variables=doc().header.systemVariables
  const spaceLabel=document.querySelector('.stage-label [data-i18n="modelSpace"]')
  if(spaceLabel)spaceLabel.textContent=activeSpaceId()===spaces.modelSpaceId?t('modelSpace'):(i18n.locale==='zh'?'图纸空间':'PAPER SPACE')
  orthoEnabled=Number(variables.ORTHOMODE??0)!==0;polarEnabled=Number(variables.POLARMODE??0)!==0
  const configuredAngle=Number(variables.POLARANG??45);polarAngle=configuredAngle>0&&configuredAngle<=180&&Number.isFinite(configuredAngle)?configuredAngle:45;syncTrackingButtons()
  const allEntities=doc().listEntities(),modelSpaceId=spaces.modelSpaceId,layerEntityCounts=new Map()
  let modelEntityCount=0
  for(const entity of allEntities){
    if(entity.ownerId===modelSpaceId)modelEntityCount++
    layerEntityCounts.set(entity.payload?.layerId,(layerEntityCounts.get(entity.payload?.layerId)??0)+1)
  }
  const tabs=$('document-tabs');for(const old of tabs.querySelectorAll('[data-document]'))old.remove()
  for(const drawing of session?.documents?.values()??[]){const button=document.createElement('button');button.dataset.document=drawing.id;button.textContent=documentTitle(drawing);button.title=documentTitle(drawing);button.classList.toggle('active',drawing.id===session.activeDocumentId);button.onclick=()=>activateDrawing(drawing.id);tabs.insertBefore(button,$('new-drawing'))}
  $('project-file-count').textContent=String(session?.documents.size??1)
  const activeTitle=documentTitle(doc()),discipline=documentDiscipline(doc());$('drawing-title').textContent=activeTitle;$('top-file-name').textContent=activeTitle;$('drawing-discipline').textContent=`${discipline} · 2D`;$('sample-discipline').textContent=discipline
  $('entity-count').textContent=`${allEntities.length.toLocaleString()} ${t('entities')}`;$('revision').textContent=`REV ${doc().revision}`
  $('selection-count').textContent=`${selectedIds().length} ${t('selected')}`
  $('undo').disabled=!doc().history.canUndo;$('redo').disabled=!doc().history.canRedo
  const layers=doc().getTable('layers').records;$('layer-count').textContent=layers.length
  $('layers').replaceChildren()
  for(const layer of layers){
    const row=document.createElement('div');row.className='layer';row.dataset.layerName=layer.name
    const input=document.createElement('input');input.type='checkbox';input.checked=layer.payload.visible!==false
    input.setAttribute('aria-label',`${t(input.checked?'hideLayer':'showLayer')} · ${layer.name}`)
    input.onchange=()=>run(()=>execute('LAYERUPDATE',{id:layer.id,patch:{visible:input.checked}}))
    const swatch=document.createElement('i'),rawColor=layer.payload.trueColor
    const color=rawColor!=null?(typeof rawColor==='number'?`#${rawColor.toString(16).padStart(6,'0')}`:String(rawColor)):aciColor(layer.payload.color??7)
    swatch.style.setProperty('--layer-color',color)
    const name=document.createElement('span');name.textContent=layer.name;name.title=layer.name;row.dataset.frozen=String(layer.payload.frozen===true)
    if(layer.payload.frozen===true){name.textContent+=` · ${t('frozenLayer')}`;name.title=name.textContent}
    const count=document.createElement('small');count.textContent=layerEntityCounts.get(layer.id)??0
    const lock=document.createElement('button'),locked=layer.payload.locked===true;lock.className='layer-lock';lock.innerHTML=kjdrawIcon(locked?'lock':'unlock');lock.title=`${t(locked?'unlockLayer':'lockLayer')} · ${layer.name}`;lock.setAttribute('aria-label',lock.title);lock.setAttribute('aria-pressed',String(locked));lock.onclick=()=>run(()=>execute('LAYERUPDATE',{id:layer.id,patch:{locked:!locked}}))
    const current=document.createElement('button'),isCurrent=doc().getTable('layers').currentId===layer.id;current.className='layer-current';current.textContent=isCurrent?'●':'○';current.title=`${t(isCurrent?'currentLayer':'setCurrentLayer')} · ${layer.name}`;current.setAttribute('aria-label',current.title);current.setAttribute('aria-pressed',String(isCurrent));current.disabled=isCurrent;current.onclick=()=>run(()=>execute('LAYERCURRENT',{id:layer.id}))
    const edit=document.createElement('button');edit.innerHTML=kjdrawIcon('panel');edit.title=`${t('editLayer')} · ${layer.name}`;edit.setAttribute('aria-label',edit.title)
    edit.onclick=()=>run(async()=>{const linetypes=doc().getTable('linetypes').records,values=await requestLocalCommand({title:t('editLayer'),fields:[{name:'name',label:t('layerName'),value:layer.name},{name:'color',label:t('layerColor'),type:'number',value:layer.payload.color??7,step:1},{name:'linetypeId',label:t('layerLinetype'),value:layer.payload.linetypeId??linetypes[0]?.id,options:linetypes.map(item=>[item.id,item.name])},{name:'lineweight',label:t('layerLineweight'),value:String(layer.payload.lineweight??-1),options:LAYER_LINEWEIGHTS.map(value=>[String(value),value===-1?t('byLayer'):value===0?'0.00 mm':`${(value/100).toFixed(2)} mm`])},{name:'visible',label:t('visibleLayer'),type:'checkbox',value:layer.payload.visible!==false,required:false},{name:'locked',label:t('lockedLayer'),type:'checkbox',value:layer.payload.locked===true,required:false},{name:'frozen',label:t('freezeLayer'),type:'checkbox',value:layer.payload.frozen===true,required:false},{name:'current',label:t('setCurrentLayer'),type:'checkbox',value:isCurrent,required:false}]});if(!values)return;const color=Number(values.color);if(!Number.isInteger(color)||color<1||color>255)throw new Error(t('layerColorRange'));await execute('LAYERUPDATE',{id:layer.id,newName:values.name.trim()||layer.name,patch:{color,trueColor:null,linetypeId:values.linetypeId,lineweight:Number(values.lineweight),visible:values.visible,locked:values.locked,frozen:values.frozen},current:values.current})})
    row.append(input,swatch,name,count,lock,current,edit);$('layers').append(row)
  }
  filterLayers()
  replaceSelection(selectedIds());const entity=primarySelection()?doc().getObject(primarySelection()):null,selectedEntities=selectedIds().map(id=>doc().getObject(id)).filter(item=>item?.kind==='entity');syncAnnotationFillControls()
  $('inspector').replaceChildren();const title=document.createElement('h3');title.textContent=selectedIds().length>1?`${selectedIds().length} ${t('objectsSelected')}`:entity?entity.type:t('drawingDocument');$('inspector').append(title)
  if(entity){
    if(selectedIds().length>1){const summary=document.createElement('div');summary.className='selection-summary';summary.textContent=`${t('primary')}: ${entity.type} · ${t('groupHint')}`;$('inspector').append(summary)}
    field($('inspector'),t('handle'),entity.handle);field($('inspector'),t('layer'),doc().getObject(entity.payload.layerId)?.name??'0');if(entity.payload.radius)field($('inspector'),t('radius'),entity.payload.radius.toFixed(3));if(entity.payload.text)field($('inspector'),t('textField'),entity.payload.text)
    const editor=document.createElement('div');editor.className='property-editor'
    const layerLabel=document.createElement('label');layerLabel.textContent=t('layer');const layerSelect=document.createElement('select');layerSelect.dataset.property='layer';const layerIds=new Set(selectedEntities.map(item=>item.payload.layerId)),commonLayerId=layerIds.size===1?[...layerIds][0]:''
    if(!commonLayerId){const option=document.createElement('option');option.value='';option.textContent='—';option.selected=true;option.disabled=true;layerSelect.append(option)}
    for(const layer of doc().getTable('layers').records){const option=document.createElement('option');option.value=layer.id;option.textContent=layer.name;option.selected=layer.id===commonLayerId;option.disabled=layer.id!==commonLayerId&&(layer.payload.visible===false||layer.payload.locked===true||layer.payload.frozen===true);layerSelect.append(option)}
    let blockScope=null,blockMember=null,blockMembers=[],blockMemberValue=null,blockMemberValueTitle=null,blockMemberTransform=null,blockMemberPosition=null,blockMemberScale=null,blockMemberRotation=null,attributeInputs=[],attributeField=null
    if(selectedEntities.length===1&&entity.type==='INSERT'){
      const definition=doc().getObject(String(entity.payload.blockRecordId??''))
      if(definition?.kind==='block-record'&&definition.payload.isSpace!==true){
        blockMembers=(definition.payload.entityIds??[]).map(id=>doc().getObject(id)).filter(item=>item?.kind==='entity'&&!item.erased)
        field($('inspector'),t('blockDefinitionScope'),definition.name??definition.id)
        const scopeLabel=document.createElement('label');scopeLabel.textContent=t('blockEditScope');blockScope=document.createElement('select');blockScope.dataset.blockScope=''
        for(const [value,label] of [['instance',t('blockInstanceScope')],['definition',t('blockDefinitionScope')]]){const option=document.createElement('option');option.value=value;option.textContent=label;option.disabled=value==='definition'&&!blockMembers.length;blockScope.append(option)}
        scopeLabel.append(blockScope);editor.append(scopeLabel)
        const memberLabel=document.createElement('label');memberLabel.textContent=t('blockMember');memberLabel.hidden=true;blockMember=document.createElement('select');blockMember.dataset.blockMember=''
        for(const member of blockMembers){const option=document.createElement('option');option.value=member.id;option.textContent=`${member.type} · ${member.handle}`;blockMember.append(option)}
        memberLabel.append(blockMember);editor.append(memberLabel)
        const memberValueLabel=document.createElement('label');blockMemberValueTitle=document.createElement('span');blockMemberValue=document.createElement('input');memberValueLabel.hidden=true;memberValueLabel.append(blockMemberValueTitle,blockMemberValue);editor.append(memberValueLabel)
        blockMemberTransform=document.createElement('fieldset');blockMemberTransform.hidden=true
        for(const [labelText,kind]of[[t('componentPosition'),'position'],[t('componentScale'),'scale'],[t('componentRotation'),'rotation']]){const label=document.createElement('label');label.textContent=labelText;const input=document.createElement('input');input.dataset.blockMemberTransform=kind;if(kind!=='position')input.type='number';label.append(input);blockMemberTransform.append(label);if(kind==='position')blockMemberPosition=input;else if(kind==='scale')blockMemberScale=input;else blockMemberRotation=input}editor.append(blockMemberTransform)
        const attached=(entity.payload.attributeIds??[]).map(id=>doc().getObject(id)).filter(item=>item?.type==='ATTRIB'&&item.payload.parentInsertId===entity.id)
        if(attached.length){
          attributeField=document.createElement('fieldset');const legend=document.createElement('legend');legend.textContent=t('blockInstanceAttributes');attributeField.append(legend)
          for(const attribute of attached){const label=document.createElement('label');label.textContent=String(attribute.payload.tag??'');const input=document.createElement('input');input.value=String(attribute.payload.text??'');input.dataset.blockAttribute=String(attribute.payload.tag??'');attributeInputs.push(input);label.append(input);attributeField.append(label)}
          editor.append(attributeField)
        }
        const syncScope=()=>{
          const definitionMode=blockScope.value==='definition',target=definitionMode?blockMembers.find(item=>item.id===blockMember.value):entity
          memberLabel.hidden=!definitionMode;if(target?.payload.layerId)layerSelect.value=String(target.payload.layerId);if(attributeField)attributeField.hidden=definitionMode
          const text=target&&['TEXT','MTEXT','ATTDEF'].includes(target.type),radius=target&&['CIRCLE','ARC'].includes(target.type)
          memberValueLabel.hidden=!definitionMode||!(text||radius);blockMemberValueTitle.textContent=t(text?'textField':'radius');blockMemberValue.type=radius?'number':'text';blockMemberValue.value=String(text?target?.payload.text??'':target?.payload.radius??'')
          const nested=definitionMode&&target?.type==='INSERT';blockMemberTransform.hidden=!nested;if(nested){blockMemberPosition.value=`${Number(target.payload.position?.[0]??0)}, ${Number(target.payload.position?.[1]??0)}`;blockMemberScale.value=String(Number(target.payload.scale?.[0]??1));blockMemberRotation.value=String(Number(target.payload.rotation??0)*180/Math.PI)}
        }
        blockScope.onchange=syncScope;blockMember.onchange=syncScope
        const note=document.createElement('div');note.className='selection-summary';note.dataset.blockScope='';note.textContent=t('blockScopeHint');$('inspector').append(note)
      }
    }
    layerLabel.append(layerSelect);editor.append(layerLabel)
    const styleSelect=(property,labelText,values,selectedValues)=>{const label=document.createElement('label');label.textContent=labelText;const select=document.createElement('select');select.dataset.property=property;const common=selectedValues.size===1?[...selectedValues][0]:'';if(selectedValues.size!==1){const option=document.createElement('option');option.value='';option.textContent='—';option.selected=true;option.disabled=true;select.append(option)}for(const [value,text] of values){const option=document.createElement('option');option.value=value;option.textContent=text;option.selected=value===common;select.append(option)}label.append(select);editor.append(label);return{select,common}}
    const colorStyle=styleSelect('color',t('entityColor'),[['256',t('byLayer')],...Array.from({length:255},(_,index)=>[String(index+1),String(index+1)])],new Set(selectedEntities.map(item=>String(item.payload.color??256))))
    const linetypeStyle=styleSelect('linetype',t('entityLinetype'),[['',t('byLayer')],...doc().getTable('linetypes').records.map(item=>[item.id,item.name])],new Set(selectedEntities.map(item=>String(item.payload.linetypeId??''))))
    const lineweightStyle=styleSelect('lineweight',t('entityLineweight'),LAYER_LINEWEIGHTS.map(value=>[String(value),value===-1?t('byLayer'):value===0?'0.00 mm':`${(value/100).toFixed(2)} mm`]),new Set(selectedEntities.map(item=>String(item.payload.lineweight??-1))))
    const textEntities=selectedEntities.filter(item=>['TEXT','MTEXT','ATTDEF','ATTRIB'].includes(item.type));let textStyleSelect=null,commonTextStyleId=''
    if(textEntities.length===selectedEntities.length){const table=doc().getTable('textStyles'),styleIds=new Set(textEntities.map(item=>item.payload.styleId??table.currentId));commonTextStyleId=styleIds.size===1?[...styleIds][0]:'';const label=document.createElement('label');label.textContent=i18n.locale==='zh'?'文字样式':'Text style';textStyleSelect=document.createElement('select');textStyleSelect.dataset.property='text-style';if(!commonTextStyleId){const option=document.createElement('option');option.value='';option.textContent='—';option.disabled=true;option.selected=true;textStyleSelect.append(option)}for(const style of table.records){const option=document.createElement('option');option.value=style.id;option.textContent=style.name;option.selected=style.id===commonTextStyleId;textStyleSelect.append(option)}label.append(textStyleSelect);editor.append(label)}
    const scaleValues=new Set(selectedEntities.map(item=>String(item.payload.linetypeScale??1))),commonScale=scaleValues.size===1?[...scaleValues][0]:''
    const scaleLabel=document.createElement('label');scaleLabel.textContent=t('linetypeScale');const scaleInput=document.createElement('input');scaleInput.type='number';scaleInput.min='0.000001';scaleInput.step='0.1';scaleInput.value=commonScale;scaleInput.placeholder='—';scaleInput.dataset.property='linetype-scale';scaleLabel.append(scaleInput);editor.append(scaleLabel)
    let valueInput=null
    let textFields=null,leaderFields=null
    if(selectedEntities.length===1&&(entity.type==='CIRCLE'||entity.type==='ARC')){const label=document.createElement('label');label.textContent=t('radius');valueInput=document.createElement('input');valueInput.type='number';valueInput.min='0.000001';valueInput.step='0.1';valueInput.value=entity.payload.radius;label.append(valueInput);editor.append(label)}
    if(selectedEntities.length===1&&['TEXT','MTEXT','ATTDEF','ATTRIB'].includes(entity.type)){const labeled=(labelText,input)=>{const label=document.createElement('label');label.textContent=labelText;label.append(input);editor.append(label);return input};valueInput=document.createElement(entity.type==='MTEXT'?'textarea':'input');valueInput.value=entity.payload.text??'';labeled(t('textField'),valueInput);const height=document.createElement('input');height.type='number';height.required=true;height.min=String(Number.EPSILON);height.step='any';height.value=String(entity.payload.height??2.5);height.dataset.property='text-height';labeled(i18n.locale==='zh'?'高度':'Height',height);const rotation=document.createElement('input');rotation.type='number';rotation.required=true;rotation.step='any';rotation.value=String(Number(entity.payload.rotation??0)*180/Math.PI);rotation.dataset.property='text-rotation';labeled(i18n.locale==='zh'?'旋转（度）':'Rotation (degrees)',rotation);const alignment=document.createElement('select'),options=[['1',i18n.locale==='zh'?'左上':'Top left'],['2',i18n.locale==='zh'?'中上':'Top center'],['3',i18n.locale==='zh'?'右上':'Top right'],['4',i18n.locale==='zh'?'左中':'Middle left'],['5',i18n.locale==='zh'?'居中':'Middle center'],['6',i18n.locale==='zh'?'右中':'Middle right'],['7',i18n.locale==='zh'?'左下':'Bottom left'],['8',i18n.locale==='zh'?'中下':'Bottom center'],['9',i18n.locale==='zh'?'右下':'Bottom right']];alignment.dataset.property='text-alignment';const currentAlignment=entity.type==='MTEXT'?Number(entity.payload.attachmentPoint??1):(Number(entity.payload.verticalAlignment??0)===3?1:Number(entity.payload.verticalAlignment??0)===2?4:7)+Number(entity.payload.horizontalAlignment??0);for(const [value,labelText] of options)alignment.add(new Option(labelText,value,false,Number(value)===currentAlignment));labeled(i18n.locale==='zh'?'对齐':'Alignment',alignment);textFields={height,rotation,alignment}}
    if(selectedEntities.length===1&&entity.type==='LEADER'){const annotation=entity.payload.annotationId?doc().getObject(entity.payload.annotationId):null,labeled=(labelText,input)=>{const label=document.createElement('label');label.textContent=labelText;label.append(input);editor.append(label);return input},text=labeled(i18n.locale==='zh'?'引线文字':'Annotation text',document.createElement('textarea')),style=labeled(i18n.locale==='zh'?'文字样式':'Text style',document.createElement('select')),height=labeled(i18n.locale==='zh'?'文字高度':'Text height',document.createElement('input')),width=labeled(i18n.locale==='zh'?'文字宽度':'Text width',document.createElement('input')),rotation=labeled(i18n.locale==='zh'?'旋转（度）':'Rotation (degrees)',document.createElement('input')),attachment=labeled(i18n.locale==='zh'?'文字对齐':'Text attachment',document.createElement('select')),arrow=labeled(i18n.locale==='zh'?'显示箭头':'Arrowhead',document.createElement('input'));text.value=annotation?.payload.text??entity.payload.text??'';text.dataset.property='leader-text';for(const record of doc().getTable('textStyles').records)style.add(new Option(record.name,record.id,false,record.id===(annotation?.payload.styleId??doc().getTable('textStyles').currentId)));style.dataset.property='leader-style';height.type='number';height.required=true;height.min=String(Number.EPSILON);height.step='any';height.value=String(annotation?.payload.height??entity.payload.textHeight??2.5);height.dataset.property='leader-height';width.type='number';width.min=String(Number.EPSILON);width.step='any';width.placeholder=i18n.locale==='zh'?'自动':'Auto';width.value=annotation?.payload.width==null?'':String(annotation.payload.width);width.dataset.property='leader-width';rotation.type='number';rotation.required=true;rotation.step='any';rotation.value=String(Number(annotation?.payload.rotation??0)*180/Math.PI);rotation.dataset.property='leader-rotation';for(const [value,en,zh] of [[1,'Top left','左上'],[2,'Top center','中上'],[3,'Top right','右上'],[4,'Middle left','左中'],[5,'Middle center','居中'],[6,'Middle right','右中'],[7,'Bottom left','左下'],[8,'Bottom center','中下'],[9,'Bottom right','右下']])attachment.add(new Option(i18n.locale==='zh'?zh:en,String(value),false,Number(annotation?.payload.attachmentPoint??7)===value));attachment.dataset.property='leader-attachment';arrow.type='checkbox';arrow.checked=entity.payload.arrowEnabled!==false;arrow.dataset.property='leader-arrow';leaderFields={text,style,height,width,rotation,attachment,arrow}}
    let dimensionFields=null
    if(selectedEntities.length===1&&entity.type==='DIMENSION'){
      const table=doc().getTable('dimensionStyles'),styleId=entity.payload.styleId??table.currentId,styleRecord=doc().getObject(styleId)
      const labeled=(name,labelText,input)=>{const label=document.createElement('label');label.textContent=labelText;input.dataset.property=name;label.append(input);editor.append(label);return input}
      const style=labeled('dimension-style',i18n.locale==='zh'?'标注样式':'Dimension style',document.createElement('select'))
      for(const record of table.records){const option=document.createElement('option');option.value=record.id;option.textContent=record.name;option.selected=record.id===styleId;style.append(option)}
      const number=(name,labelText,value,min,max,step)=>{const input=document.createElement('input');input.type='number';input.required=true;input.min=String(min);if(max!=null)input.max=String(max);input.step=String(step);input.value=String(value);return labeled(name,labelText,input)}
      const precision=number('dimension-precision',i18n.locale==='zh'?'标注精度':'Precision',entity.payload.precision??styleRecord?.payload.decimalPlaces??2,-1,8,1)
      const scale=number('dimension-scale',i18n.locale==='zh'?'标注整体比例':'Overall scale',entity.payload.overallScale??styleRecord?.payload.overallScale??1,.000001,null,'any')
      const textHeight=number('dimension-text-height',i18n.locale==='zh'?'标注字高':'Dimension text height',entity.payload.textHeight??styleRecord?.payload.textHeight??2.5,.000001,null,'any')
      const textOverride=document.createElement('input');textOverride.type='text';textOverride.value=entity.payload.textOverride??'';labeled('dimension-text-override',i18n.locale==='zh'?'标注文字替代':'Dimension text override',textOverride)
      dimensionFields={style,precision,scale,textHeight,textOverride}
    }
    const save=document.createElement('button')
    save.textContent=t('applyProperties')
    save.onclick=()=>run(async()=>{
      const payload={}
      if(layerSelect.value&&layerSelect.value!==commonLayerId)payload.layerId=layerSelect.value
      if(colorStyle.select.value&&colorStyle.select.value!==colorStyle.common){payload.color=Number(colorStyle.select.value);payload.trueColor=null}
      if(linetypeStyle.select.value!==linetypeStyle.common){payload.linetypeId=linetypeStyle.select.value||null;payload.linetypeName=linetypeStyle.select.value?doc().getObject(linetypeStyle.select.value)?.name:'BYLAYER'}
      if(lineweightStyle.select.value&&lineweightStyle.select.value!==lineweightStyle.common)payload.lineweight=Number(lineweightStyle.select.value)
      if(scaleInput.value&&scaleInput.value!==commonScale)payload.linetypeScale=Number(scaleInput.value)
      if(textStyleSelect?.value&&textStyleSelect.value!==commonTextStyleId)payload.styleId=textStyleSelect.value
      if(selectedEntities.length>1){if(Object.keys(payload).length)await execute('PROPERTIES',{ids:selectedEntities.map(item=>item.id),patch:{payload}});return}
      if(leaderFields){const invalid=[leaderFields.height,leaderFields.width,leaderFields.rotation].find(input=>!input.checkValidity());if(!leaderFields.text.value.trim()||invalid){invalid?.reportValidity();return}await execute('LEADEREDIT',{id:entity.id,vertices:entity.payload.vertices,textPosition:entity.payload.textPosition,text:leaderFields.text.value,styleId:leaderFields.style.value,textHeight:Number(leaderFields.height.value),width:leaderFields.width.value?Number(leaderFields.width.value):null,rotation:Number(leaderFields.rotation.value)*Math.PI/180,attachmentPoint:Number(leaderFields.attachment.value),arrowEnabled:leaderFields.arrow.checked,layerId:layerSelect.value});return}
      if(valueInput&&(entity.type==='CIRCLE'||entity.type==='ARC'))payload.radius=Number(valueInput.value)
      if(valueInput&&['TEXT','MTEXT','ATTDEF','ATTRIB'].includes(entity.type))payload.text=valueInput.value
      if(textFields){const invalid=[textFields.height,textFields.rotation].find(input=>!input.checkValidity());if(invalid){invalid.reportValidity();return}payload.height=Number(textFields.height.value);payload.rotation=Number(textFields.rotation.value)*Math.PI/180;const attachment=Number(textFields.alignment.value);if(entity.type==='MTEXT')payload.attachmentPoint=attachment;else{payload.horizontalAlignment=(attachment-1)%3;payload.verticalAlignment=attachment<=3?3:attachment<=6?2:0;if(payload.horizontalAlignment||payload.verticalAlignment)payload.alignmentPoint=payload.alignmentPoint??payload.position}}
      if(dimensionFields){const invalid=[dimensionFields.precision,dimensionFields.scale,dimensionFields.textHeight].find(input=>!input.checkValidity());if(invalid){invalid.reportValidity();return}const style=doc().getObject(dimensionFields.style.value);Object.assign(payload,{styleId:dimensionFields.style.value,styleName:style?.name??'STANDARD',precision:Number(dimensionFields.precision.value),overallScale:Number(dimensionFields.scale.value),textHeight:Number(dimensionFields.textHeight.value),textOverride:dimensionFields.textOverride.value||null})}
      if(entity.type==='INSERT'&&blockScope?.value==='definition'){
        if(!blockMember?.value)throw new Error(t('blockMember'))
        const member=blockMembers.find(item=>item.id===blockMember.value)
        if(member&&blockMemberValue&&['TEXT','MTEXT','ATTDEF'].includes(member.type))payload.text=blockMemberValue.value
        if(member&&blockMemberValue&&['CIRCLE','ARC'].includes(member.type))payload.radius=Number(blockMemberValue.value)
        if(member?.type==='INSERT'&&blockMemberTransform){const position=blockMemberPosition.value.split(/[ ,]+/).filter(Boolean).map(Number);if(position.length!==2||position.some(value=>!Number.isFinite(value)))throw new Error(t('componentPosition'));payload.position=position;payload.scale=Number(blockMemberScale.value);payload.rotation=Number(blockMemberRotation.value)*Math.PI/180}
        await execute('BLOCKDEFINITIONUPDATE',{blockRecordId:entity.payload.blockRecordId,id:blockMember.value,patch:{payload}})
      }else if(entity.type==='INSERT'){
        const attributeValues=Object.fromEntries(attributeInputs.map(input=>[input.dataset.blockAttribute,input.value]))
        await execute('BLOCKINSTANCEUPDATE',{id:entity.id,...(Object.keys(payload).length?{patch:{payload}}:{}),...(attributeInputs.length?{attributeValues}:{})})
      }
      else if(Object.keys(payload).length)await execute('PROPERTIES',{id:entity.id,patch:{payload}})
    })
    editor.append(save);$('inspector').append(editor)
    const selectedHatches=selectedEntities.filter(item=>item.type==='HATCH')
    if(selectedHatches.length===1){const hatch=selectedHatches[0],sources=selectedEntities.filter(item=>item.id!==hatch.id).map(item=>item.id),editHatch=document.createElement('button');editHatch.dataset.action='edit-hatch';editHatch.textContent=t('hatchEdit');editHatch.onclick=()=>run(()=>editSelectedHatch(hatch,sources));$('inspector').append(editHatch)}
    const erase=document.createElement('button');erase.textContent=t('deleteSelected');erase.onclick=()=>run(()=>execute('ERASE',{ids:selectedIds()}));$('inspector').append(erase)
  }
  else {field($('inspector'),t('revision'),doc().revision);field($('inspector'),t('modelEntities'),modelEntityCount);field($('inspector'),t('kernel'),doc().hasAuthoritativeBackend?'Rust / WASM':t('jsReference'));field($('inspector'),t('units'),doc().header.units??'unspecified');const editor=document.createElement('div');editor.className='property-editor';const label=document.createElement('label');label.textContent=t('globalLinetypeScale');const input=document.createElement('input');input.type='number';input.min='0.000001';input.step='0.1';input.value=String(doc().header.systemVariables.LTSCALE??1);input.dataset.property='global-linetype-scale';label.append(input);const apply=document.createElement('button');apply.textContent=t('applyProperties');apply.onclick=()=>run(()=>execute('SETVAR',{name:'LTSCALE',value:Number(input.value)}));editor.append(label,apply);$('inspector').append(editor);const help=document.createElement('div');help.className='inspector-empty';help.innerHTML=kjdrawIcon('select');help.append(document.createTextNode(t('inspectHint')));$('inspector').append(help)}
  if(measurement)renderMeasurement($('inspector'),measurement)
  syncAgentAvailability()
  render({fitOnOpen})
}
async function execute(command,args={},options={}) {
  const operationSdk=sdk,operationDocument=doc(),{preserveReceipt,...commandOptions}=options
  invalidatePlan({preserveReceipt:Boolean(preserveReceipt)})
  const envelope=operationSdk.createCommandEnvelope(command,args,{expectedRevision:operationDocument.revision,origin:'ui',...commandOptions,document:operationDocument})
  const result=await operationSdk.executeCommandEnvelope(envelope,{document:operationDocument})
  $('file-state').textContent=i18n.locale==='zh'?'内存中已修改':'Modified in memory';message(i18n.locale==='zh'?`${command} 已提交 · 版本 ${operationDocument.revision}`:`${command} committed · revision ${operationDocument.revision}`)
  if(sdk===operationSdk&&doc()===operationDocument)refresh()
  return result
}
async function query(command,args={}) {
  const result=await sdk.executeCommand(command,args)
  presentMeasurement(command,result)
  return result
}
function presentMeasurement(command,result) {
  const value=Array.isArray(result)?result[0]??{}:result??{},units=String(doc().header.units??''),rows=[]
  const number=(input,digits=3)=>Number(input).toLocaleString(i18n.locale==='zh'?'zh-CN':'en-US',{maximumFractionDigits:digits})
  if(Number.isFinite(value.distance))rows.push({label:i18n.locale==='zh'?'距离':'Distance',value:`${number(value.distance)} ${units}`})
  const length=Number.isFinite(value.length)?value.length:command==='LENGTH'&&Number.isFinite(value.value)?value.value:null
  const area=Number.isFinite(value.area)?value.area:command==='AREA'&&Number.isFinite(value.value)?value.value:null
  if(Number.isFinite(length))rows.push({label:i18n.locale==='zh'?'长度':'Length',value:`${number(length)} ${units}`})
  if(Number.isFinite(area))rows.push({label:i18n.locale==='zh'?'面积':'Area',value:`${number(area)} ${units}²`})
  if(Number.isFinite(value.radius))rows.push({label:i18n.locale==='zh'?'半径':'Radius',value:`${number(value.radius)} ${units}`})
  if(Number.isFinite(value.degrees))rows.push({label:i18n.locale==='zh'?'角度':'Angle',value:`${number(value.degrees,2)}°`})
  if(Array.isArray(value.point))rows.push({label:i18n.locale==='zh'?'坐标':'Coordinate',value:`X ${number(value.point[0])} · Y ${number(value.point[1])}`})
  if(Array.isArray(value.firstPoint))rows.push({label:i18n.locale==='zh'?'起点':'Start',value:`${number(value.firstPoint[0])}, ${number(value.firstPoint[1])}`})
  if(Array.isArray(value.secondPoint))rows.push({label:i18n.locale==='zh'?'终点':'End',value:`${number(value.secondPoint[0])}, ${number(value.secondPoint[1])}`})
  if(!rows.length)rows.push({label:command,value:i18n.locale==='zh'?'测量完成':'Complete'})
  measurement={command,rows,raw:result}
  if(!workbench.classList.contains('inspector-open'))$('toggle-inspector').click();selectSidePanel('properties');refresh();message(`${command} completed · drawing unchanged`)
}
function requireSelection(){const entity=primarySelection()?doc().getObject(primarySelection()):null;if(!entity)throw new Error(t('selectFirst'));return entity}
function hatchLoopText(loop){
  if(!Array.isArray(loop?.vertices))return ''
  return loop.vertices.map(value=>{const point=Array.isArray(value)?value:value?.point;return Array.isArray(point)?String(Number(point[0]))+','+String(Number(point[1])):''}).filter(Boolean).join('; ')
}
function parseHatchVertices(text){
  return String(text).split(/[;\n]+/).map(value=>value.trim()).filter(Boolean).map((value,index)=>{const point=value.split(/[ ,]+/).filter(Boolean).map(Number);if(point.length!==2||point.some(item=>!Number.isFinite(item)))throw new Error('HATCHEDIT: island vertex '+index+' must contain finite x,y coordinates');return point})
}
async function editSelectedHatch(entity,sourceIds=[]){
  const drawing=doc(),revision=drawing.revision,loops=Array.isArray(entity.payload.boundaryLoops)?entity.payload.boundaryLoops:[],innerIndexes=loops.map((loop,index)=>loop?.external===false?index:-1).filter(index=>index>=0)
  const operations=[['update-pattern',t('hatchPatternOnly')],['add-island',t('hatchAddIsland')]]
  if(innerIndexes.length)operations.push(['replace-island',t('hatchReplaceIsland')],['remove-island',t('hatchRemoveIsland')])
  if(sourceIds.length){operations.push(['add-selected',t('hatchAddSelected')]);if(innerIndexes.length)operations.push(['replace-selected',t('hatchReplaceSelected')])}
  const sources=sourceIds.map(id=>drawing.getObject(id)).filter(Boolean),review=sources.length?'\n'+t('hatchSourceReview')+': '+sources.map(value=>value.type+' · '+value.handle).join(' · '):''
  const choice=await requestLocalCommand({title:t('hatchEdit'),description:t('hatchEditHelp')+review,fields:[{name:'operation',label:t('hatchOperation'),value:sourceIds.length?'add-selected':'update-pattern',options:operations}]})
  if(!choice)return
  const operation=choice.operation,fields=[]
  if(operation==='replace-island'||operation==='replace-selected'||operation==='remove-island')fields.push({name:'loopIndex',label:t('hatchIsland'),value:innerIndexes[0],options:innerIndexes.map(index=>[String(index),String(index)])})
  if(operation==='add-island'||operation==='replace-island')fields.push({name:'vertices',label:t('hatchVertices'),value:operation==='replace-island'?hatchLoopText(loops[innerIndexes[0]]):''})
  fields.push({name:'patternScale',label:t('hatchScale'),type:'number',min:0.000000001,step:'any',value:Number(entity.payload.patternScale??1)},{name:'patternAngle',label:t('hatchAngle'),type:'number',step:'any',value:Number(entity.payload.patternAngle??0)*180/Math.PI})
  const values=await requestLocalCommand({title:t('hatchEdit'),description:t('hatchEditHelp'),submitLabel:t('hatchApply'),fields})
  if(!values)return
  const exactSource=operation==='add-selected'||operation==='replace-selected',command={id:entity.id,operation:operation.replace('-selected','-island'),patternScale:Number(values.patternScale),patternAngle:Number(values.patternAngle)*Math.PI/180}
  if(operation==='replace-island'||operation==='replace-selected'||operation==='remove-island')command.loopIndex=Number(values.loopIndex)
  if(operation==='add-island'||operation==='replace-island')command.vertices=parseHatchVertices(values.vertices)
  if(exactSource)command.sourceIds=sourceIds
  await execute('HATCHEDIT',command,{expectedRevision:revision})
}
async function openBlockCreator(){
  const drawing=doc(),ids=selectedIds(),revision=drawing.revision
  if(!ids.length)throw new Error(t('selectFirst'))
  const values=await requestLocalCommand({title:t('blockCreate'),description:t('blockCreateHelp'),submitLabel:t('blockCreate'),fields:[
    {name:'name',label:t('blockName'),value:''},{name:'basePoint',label:t('blockBasePoint'),value:'0, 0'},{name:'attributes',label:t('blockAttributes'),value:'',required:false},
  ]})
  if(!values)return
  const basePoint=String(values.basePoint).split(/[ ,]+/).filter(Boolean).map(Number)
  if(basePoint.length!==2||basePoint.some(value=>!Number.isFinite(value)))throw new Error(t('blockBasePoint'))
  const attributeDefinitions=String(values.attributes).split(/[;\n]+/).map(value=>value.trim()).filter(Boolean).map((value,index)=>{const separator=value.indexOf('='),tag=(separator<0?value:value.slice(0,separator)).trim(),defaultValue=separator<0?'':value.slice(separator+1).trim();return{tag,prompt:tag,defaultValue,position:[0,-index*4,0]}})
  if(doc()!==drawing)throw new Error(t('drawingChanged'))
  const receipt=await execute('BLOCKCREATE',{name:String(values.name).trim(),ids,basePoint,attributeDefinitions},{expectedRevision:revision})
  if(receipt.result.insert)replaceSelection([receipt.result.insert.id]);setTool('select');refresh();fit()
}
function insertableBlocks(drawing=doc()){
  return drawing.getTable('blockRecords').records.filter(record=>!record.erased&&record.payload?.isSpace!==true&&Array.isArray(record.payload?.entityIds)&&record.payload.entityIds.some(id=>{const member=drawing.getObject(id);return member?.kind==='entity'&&!member.erased}))
}
function blockInsertionLayer(drawing=doc()){
  const layer=drawing.getObject(drawing.getTable('layers').currentId)
  return layer?.kind==='table-record'&&!layer.erased&&layer.payload.visible!==false&&layer.payload.locked!==true&&layer.payload.frozen!==true?layer:null
}
function syncBlockInsertControl(){
  const button=$('block-insert');if(!button)return
  const ready=Boolean(sdk&&session),blocks=ready?insertableBlocks():[],layer=ready?blockInsertionLayer():null
  button.disabled=!ready||!blocks.length||!layer
  button.title=!ready?t('blockInsertUnavailable'):!blocks.length?t('blockInsertEmpty'):!layer?t('blockInsertLayerLocked'):t('blockInsertHelp')
}
async function openBlockInserter(){
  const drawing=doc(),revision=drawing.revision,blocks=insertableBlocks(drawing)
  if(!blocks.length)throw new Error(t('blockInsertEmpty'))
  if(!blockInsertionLayer(drawing))throw new Error(t('blockInsertLayerLocked'))
  const selected=await requestLocalCommand({title:t('blockInsert'),description:t('blockInsertHelp'),fields:[
    {name:'blockRecordId',label:t('blockDefinition'),value:blocks[0].id,options:blocks.map(block=>[block.id,block.name])},
  ]})
  if(!selected)return
  const block=blocks.find(item=>item.id===selected.blockRecordId)
  if(!block)throw new Error(t('blockInsertEmpty'))
  const definitions=(block.payload.entityIds??[]).map(id=>drawing.getObject(id)).filter(item=>item?.kind==='entity'&&!item.erased&&item.type==='ATTDEF')
  const fields=[
    {name:'position',label:t('blockInsertPosition'),value:'0, 0'},
    {name:'scaleX',label:t('blockInsertScaleX'),type:'number',step:'any',value:1},
    {name:'scaleY',label:t('blockInsertScaleY'),type:'number',step:'any',value:1},
    {name:'scaleZ',label:t('blockInsertScaleZ'),type:'number',step:'any',value:1},
    {name:'rotation',label:t('componentRotation'),type:'number',step:'any',value:0},
    ...definitions.map((definition,index)=>({name:`attribute_${index}`,label:`${t('blockAttributeValue')} · ${String(definition.payload.tag)}`,value:String(definition.payload.text??''),required:false})),
  ]
  const validate=values=>{
    const position=String(values.position).split(/[ ,]+/).filter(Boolean).map(Number)
    if(position.length!==2||position.some(value=>!Number.isFinite(value)))return t('blockInsertPositionInvalid')
    if([values.scaleX,values.scaleY,values.scaleZ].some(value=>!Number.isFinite(value)||value===0))return t('blockInsertScaleInvalid')
    if(!Number.isFinite(values.rotation))return t('blockInsertRotationInvalid')
    if(Math.abs(Math.abs(values.scaleX)-Math.abs(values.scaleY))>1e-12*Math.max(Math.abs(values.scaleX),Math.abs(values.scaleY),1)){
      const angle=Number(values.rotation)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle)
      const matrix=[values.scaleX*c,values.scaleX*s,-values.scaleY*s,values.scaleY*c,0,0]
      try{
        for(const id of block.payload.entityIds??[]){
          const member=drawing.getObject(id)
          if(member?.kind==='entity'&&!member.erased)transformEntityPayload(member.type,member.payload,matrix)
        }
      }catch(error){
        if(error?.message==='Operation would turn circular geometry into non-circular geometry')return t('blockInsertNonuniformUnsupported')
        throw error
      }
    }
    return ''
  }
  const values=await requestLocalCommand({title:`${t('blockInsert')} · ${block.name}`,description:t('blockInsertReview'),submitLabel:t('blockInsert'),fields,validate})
  if(!values)return
  if(doc()!==drawing||drawing.revision!==revision||!insertableBlocks(drawing).some(item=>item.id===block.id))throw new Error(t('drawingChanged'))
  const layer=blockInsertionLayer(drawing)
  if(!layer)throw new Error(t('blockInsertLayerLocked'))
  const position=String(values.position).split(/[ ,]+/).filter(Boolean).map(Number)
  const attributeValues=Object.fromEntries(definitions.map((definition,index)=>[String(definition.payload.tag),String(values[`attribute_${index}`]??'')]))
  const receipt=await execute('BLOCKINSERT',{blockRecordId:block.id,position,scale:[Number(values.scaleX),Number(values.scaleY),Number(values.scaleZ)],rotation:Number(values.rotation)*Math.PI/180,attributeValues,layerId:layer.id,ownerId:activeSpaceId()},{expectedRevision:revision})
  replaceSelection([receipt.result.id]);setTool('select');refresh();fit()
}
async function openComponentLibrary(){
  const drawing=doc(),revision=drawing.revision,locale=i18n.locale==='zh'?'zh-CN':'en'
  const search=await requestLocalCommand({title:t('componentLibrary'),description:t('componentSearchHelp'),fields:[
    {name:'query',label:t('componentQuery'),value:''},
    {name:'category',label:t('componentCategory'),value:'',required:false,options:[['',t('componentAll')],['mechanical',i18n.locale==='zh'?'机械':'Mechanical'],['architecture',i18n.locale==='zh'?'建筑':'Architecture'],['electrical',i18n.locale==='zh'?'电气':'Electrical']]},
  ]})
  if(!search)return
  const found=await sdk.executeCommand('COMPONENTSEARCH',{query:search.query,category:search.category,locale,limit:20},{document:drawing})
  if(!found.items.length)throw new Error(t('componentNoResults'))
  const selected=await requestLocalCommand({title:t('componentLibrary'),description:t('componentSearchHelp'),fields:[{name:'componentId',label:t('componentResult'),value:found.items[0].id,options:found.items.map(item=>[item.id,`${locale==='zh-CN'?item.title.zh:item.title.en} · ${item.license.spdx}`])}]})
  if(!selected)return
  const component=found.items.find(item=>item.id===selected.componentId)
  if(!component)throw new Error(t('componentNoResults'))
  const review=(locale==='zh-CN'?component.description.zh:component.description.en)+`\n${component.id}@${component.version}\n${component.license.spdx} · ${component.license.source}\n${component.license.sourceUrl}`
  const fields=[...component.parameters.map(parameter=>({name:`parameter_${parameter.name}`,label:`${locale==='zh-CN'?parameter.label.zh:parameter.label.en} (${parameter.unit})`,type:'number',value:parameter.default,min:parameter.minimum,max:parameter.maximum,step:parameter.integer?1:'any'})),
    {name:'position',label:t('componentPosition'),value:'0, 0'},{name:'scale',label:t('componentScale'),type:'number',value:1,min:.000001,max:1000000,step:'any'},{name:'rotation',label:t('componentRotation'),type:'number',value:0,min:-360,max:360,step:'any'}]
  const values=await requestLocalCommand({title:locale==='zh-CN'?component.title.zh:component.title.en,description:review,submitLabel:t('componentInsert'),fields})
  if(!values)return
  const position=String(values.position).split(/[ ,]+/).filter(Boolean).map(Number)
  if(position.length!==2||position.some(value=>!Number.isFinite(value)))throw new Error(t('componentPosition'))
  const parameters=Object.fromEntries(component.parameters.map(parameter=>[parameter.name,Number(values[`parameter_${parameter.name}`])]))
  if(doc()!==drawing)throw new Error(t('drawingChanged'))
  const receipt=await execute('COMPONENTINSERT',{componentId:component.id,version:component.version,units:drawing.header.units,parameters,position,scale:Number(values.scale),rotation:Number(values.rotation)*Math.PI/180},{expectedRevision:revision})
  replaceSelection([receipt.result.insert.id]);setTool('select');refresh();fit()
}
function requestLocalCommand({title,description='',submitLabel,fields=[],validate}) {
  const dialog=$('app-dialog'),form=$('dialog-form'),fieldRoot=$('dialog-fields'),error=$('dialog-error')
  form.onkeydown=event=>{if(event.key==='Enter'&&event.target.tagName==='INPUT'){event.preventDefault();form.requestSubmit($('dialog-submit'))}}
  $('dialog-title').textContent=title;$('dialog-description').textContent=description;$('dialog-description').hidden=!description
  $('dialog-submit').textContent=submitLabel??t('continue');fieldRoot.replaceChildren();error.textContent='';error.hidden=true
  const controls=[]
  for(const field of fields){
    const label=document.createElement('label');label.textContent=field.label;const input=document.createElement(field.options?'select':field.type==='textarea'?'textarea':'input');input.name=field.name
    if(field.options){for(const [value,text] of field.options){const option=document.createElement('option');option.value=value;option.textContent=text;input.append(option)}}else if(input.tagName==='INPUT')input.type=field.type??'text'
    input.value=field.value??'';if(input.type==='checkbox')input.checked=Boolean(field.value);if(field.min!=null)input.min=String(field.min);if(field.max!=null)input.max=String(field.max);if(field.step!=null)input.step=String(field.step);input.required=field.required!==false;input.autocomplete='off';label.append(input);fieldRoot.append(label);controls.push(input)
    input.disabled=field.disabled===true
  }
  const controlByName=new Map(controls.map(input=>[input.name,input]))
  const read=input=>input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value
  const values=()=>Object.fromEntries(controls.map(input=>[input.name,read(input)]))
  for(const [index,field] of fields.entries())if(field.onChange)controls[index].addEventListener('change',()=>field.onChange({get:name=>read(controlByName.get(name)),set:(name,value)=>{controlByName.get(name).value=String(value)},setDisabled:(name,value)=>{controlByName.get(name).disabled=Boolean(value)}}))
  for(const input of controls)input.addEventListener('input',()=>{error.textContent='';error.hidden=true})
  return new Promise(resolve=>{
    form.onsubmit=event=>{if(event.submitter!==$('dialog-submit')||!validate)return;let issue='';try{issue=validate(values())??''}catch(failure){issue=failure?.message??String(failure)}if(issue){event.preventDefault();error.textContent=issue;error.hidden=false;error.focus()}}
    const close=()=>{dialog.removeEventListener('close',close);form.onsubmit=null;if(dialog.returnValue!=='default'){resolve(null);return}resolve(values())}
    dialog.addEventListener('close',close);dialog.returnValue='cancel';dialog.showModal();queueMicrotask(()=>controls[0]?.focus())
  })
}
async function transformSelection(command){
  return beginModification(command.toLowerCase())
}
function cancelBoundaryEdit({announce=false}={}){
  const task=boundaryEdit;if(!task)return
  boundaryEdit=null;task.session.cancel();$('boundary-edit-controls')?.setAttribute('hidden','')
  delete workbench.dataset.boundaryEdit;delete workbench.dataset.boundaryOperation
  canvas.style.cursor=tool==='pan'?'grab':'default'
  if(announce){$('hint').textContent=t('drawingChanged');message($('hint').textContent)}
}
function boundaryControls(){
  let controls=$('boundary-edit-controls');if(controls)return controls
  controls=document.createElement('div');controls.id='boundary-edit-controls';controls.className='draft-options';controls.setAttribute('role','toolbar')
  const title=document.createElement('strong');title.id='boundary-edit-title'
  const count=document.createElement('span');count.id='boundary-edit-count'
  controls.append(title,count)
  for(const [id,action] of [['boundary-edit-confirm',()=>run(confirmBoundaryEdit)],['boundary-edit-finish',finishBoundaryEdit],['boundary-edit-cancel',()=>{setTool('select');message(i18n.locale==='zh'?'已取消边界操作；已完成的修改仍可撤销。':'Boundary editing cancelled; completed edits remain undoable.')} ]]){
    const button=document.createElement('button');button.id=id;button.type='button';button.onclick=action;controls.append(button)
  }
  $('drop-zone').append(controls);return controls
}
function updateBoundaryEditHint(){
  const task=boundaryEdit;if(!task)return
  const state=task.session.state,zh=i18n.locale==='zh',controls=boundaryControls(),choosing=state.phase==='boundaries'
  controls.hidden=false;controls.setAttribute('aria-label',zh?'连续边界编辑':'Continuous boundary editing')
  workbench.dataset.boundaryEdit=state.phase;workbench.dataset.boundaryOperation=state.operation
  $('boundary-edit-title').textContent=state.operation.toUpperCase()
  $('boundary-edit-count').textContent=zh?`${state.boundaryIds.length} 个边界 · ${state.committedCount} 次修改`:`${state.boundaryIds.length} ${state.boundaryIds.length===1?'boundary':'boundaries'} · ${state.committedCount} ${state.committedCount===1?'edit':'edits'}`
  $('boundary-edit-confirm').textContent=zh?'确认边界 ↵':'Confirm boundaries ↵';$('boundary-edit-confirm').hidden=!choosing
  $('boundary-edit-finish').textContent=zh?'完成 ↵':'Finish ↵';$('boundary-edit-finish').hidden=choosing
  $('boundary-edit-cancel').textContent=zh?'取消 Esc':'Cancel Esc'
  for(const button of controls.querySelectorAll('button'))button.disabled=state.phase==='applying'
  $('hint').textContent=task.session.prompt;message(task.session.prompt)
}
function beginBoundaryEdit(operation){
  const drawing=doc(),operationSdk=sdk,ids=selectedIds()
  setTool('select')
  const current=createBoundaryEditSession(operation,{document:drawing,boundaryIds:ids,locale:i18n.locale==='zh'?'zh':'en',isDocumentCurrent:()=>sdk===operationSdk&&doc()===drawing})
  boundaryEdit={session:current,document:drawing,preview:null};canvas.style.cursor='crosshair'
  delete workbench.dataset.lastError;updateBoundaryEditHint();render();canvas.focus()
}
function setBoundarySelection(ids,operation='replace',initialIds=boundaryEdit?.session.state.boundaryIds??[]){
  const task=boundaryEdit;if(!task||task.session.state.phase!=='boundaries')return
  const next=operation==='add'?[...new Set([...initialIds,...ids])]:operation==='remove'?initialIds.filter(id=>!ids.includes(id)):ids
  task.session.setBoundaries(next);replaceSelection(task.session.state.boundaryIds)
  delete workbench.dataset.lastError;refresh();updateBoundaryEditHint()
}
function confirmBoundaryEdit(){
  if(!boundaryEdit)return
  boundaryEdit.session.confirmBoundaries();boundaryEdit.preview=null
  delete workbench.dataset.lastError;cancelSelectionGestures();updateBoundaryEditHint();render();canvas.focus()
}
function finishBoundaryEdit({allowBusy=false}={}){
  const task=boundaryEdit;if(!task)return
  if(busy&&!allowBusy)return busyNotice()
  task.session.finish();boundaryEdit=null;$('boundary-edit-controls').hidden=true
  delete workbench.dataset.boundaryEdit;delete workbench.dataset.boundaryOperation
  setTool('select');refresh();message(i18n.locale==='zh'?'边界编辑完成。每次修改均可单独撤销。':'Boundary editing finished. Each edit can be undone separately.');canvas.focus()
}
async function applyBoundaryTarget(location){
  const task=boundaryEdit;if(!task||task.session.state.phase!=='targets')return
  const hit=canvasRenderer.hitTest(location,9,{includeLocked:true})
  if(!hit)throw new Error(i18n.locale==='zh'?'未找到目标，请点击要修剪的区段或要延伸的一端。':'No target found. Click a portion to trim or an end to extend.')
  const preview=task.session.preview(hit.entity.id,world(location));task.preview=null
  try{await task.session.apply(preview,request=>{updateBoundaryEditHint();return execute(request.command,request.arguments,{expectedRevision:request.expectedRevision})})}
  finally{if(boundaryEdit===task){if(task.session.isCurrent()){updateBoundaryEditHint();render()}else cancelBoundaryEdit({announce:true})}}
  if(boundaryEdit!==task)return
  delete workbench.dataset.lastError;replaceSelection(task.session.state.boundaryIds);refresh();updateBoundaryEditHint()
}
async function beginModification(id,{boundaryMode='choose',presetValues={}}={}){
  const ids=selectedIds(),drawing=doc(),definition=getKJModificationDefinition(id,drawing.getObject(ids[0])?.type),locale=i18n.locale==='zh'?'zh':'en'
  $('modification-tool').value=id
  if(id==='trim'||id==='extend'){
    let mode=boundaryMode
    if(mode==='choose'){
      const values=await requestLocalCommand({title:definition.label[locale],description:locale==='zh'?'连续操作：先选边界，再逐个点击目标。单次操作：使用已选目标及边界。':'Continuous: select boundaries, then click targets. Single operation: use the preselected target and boundaries.',fields:[{name:'mode',label:locale==='zh'?'工作模式':'Working mode',value:ids.length>=2?'single':'continuous',options:[['continuous',locale==='zh'?'先选边界 · 连续编辑':'Boundaries first · Continuous'],['single',locale==='zh'?'已选对象 · 单次编辑':'Preselected objects · Single operation']]}]})
      if(!values)return;mode=values.mode
    }
    if(doc()!==drawing)throw new Error(t('drawingChanged'))
    if(mode==='continuous'){beginBoundaryEdit(id);return}
  }
  validateKJModificationSelection(definition,ids.map(id=>drawing.getObject(id)),locale)
  const bound={documentId:drawing.id,revision:drawing.revision,ids,selectionCenter:getKJModificationSelectionCenter(ids.map(id=>drawing.getObject(id)))}
  let values={}
  if(definition.fields.length){values=await requestLocalCommand({title:definition.label[locale],description:definition.description[locale],fields:definition.fields.map(field=>({name:field.key,label:field.label[locale],type:field.type==='boolean'?'checkbox':'number',value:presetValues[field.key]??field.default,min:field.min,max:field.max,step:field.type==='integer'?1:field.step??'any',required:field.type!=='boolean'}))});if(!values)return}
  if(!translationValid(bound))throw new Error(t('drawingChanged'))
  setTool('select');modification={...bound,definition,values,points:[]};canvas.style.cursor='crosshair'
  if(!definition.pointKeys.length)await commitModification()
  else {updateModificationHint();canvas.focus()}
}
function updateModificationHint(){if(!modification)return;const locale=i18n.locale==='zh'?'zh':'en';$('hint').textContent=`${modification.definition.label[locale]} · ${modification.definition.pointKeys[modification.points.length]?.label[locale]??''} · x,y / @dx,dy · Esc`;message($('hint').textContent)}
async function addModificationPoint(p){
  if(!translationValid(modification)){setTool('select');throw new Error(t('drawingChanged'))}
  modification.points.push(p);start=p
  if(modification.points.length>=modification.definition.pointKeys.length)await commitModification()
  else {updateModificationHint();render()}
}
async function commitModification(){
  const task=modification;if(!translationValid(task)){setTool('select');throw new Error(t('drawingChanged'))}
  let receipt
  try {const command=buildKJModificationCommand(task.definition.id,{ids:task.ids,values:task.values,points:task.points,selectionCenter:task.selectionCenter});receipt=await execute(command.command,command.arguments,{expectedRevision:task.revision})}
  catch(error){if(translationValid(task)&&task.points.length){task.points.pop();start=task.points.at(-1)??null;updateModificationHint();render()}else setTool('select');throw error}
  const ids=[];const collect=value=>{if(!value||typeof value!=='object')return;if(value.id&&doc().getObject(value.id)?.kind==='entity')ids.push(value.id);else if(Array.isArray(value))value.forEach(collect);else Object.values(value).forEach(collect)};collect(receipt.result)
  if(ids.length)replaceSelection([...new Set(ids)]);setTool('select');refresh()
}
function expandConfiguredAlias(input){
  const match=/^([A-Za-z][A-Za-z0-9]*)(?=$|[\s,])/.exec(input);if(!match)return input
  const entered=match[1].toUpperCase(),command=hotkeyCommands.has(entered)?entered:resolveHotkey(entered,hotkeySettings)
  return command?command+input.slice(match[1].length):input
}
async function runTypedCommand(){
  const entered=$('command-input').value.trim(),raw=drafting&&/^(?:C|CLOSE|F|FINISH|DONE|U|BACK|ESC|CANCEL)$/i.test(entered)?entered:expandConfiguredAlias(entered);if(!raw){if(boundaryEdit){if(boundaryEdit.session.state.phase==='boundaries')confirmBoundaryEdit();else finishBoundaryEdit({allowBusy:true})}else if(fence)finishFence();else if(drafting?.session.state.canFinish)await applyDraftInput(null,{finish:true});return}
  if(/^(?:TRIM|EXTEND)$/i.test(raw)){$('command-input').value='';await beginModification(raw.toLowerCase(),{boundaryMode:'continuous'});return}
  if(/^FENCE$/i.test(raw)){$('command-input').value='';setTool('fence');canvas.focus();return}
  if(/^(?:SELECTALL|ALL)$/i.test(raw)){$('command-input').value='';setTool('select');applySelection(canvasRenderer.selectAll(),'replace');return}
  if(translation&&isDraftPointInput(raw)){
    if(!translationValid(translation)){setTool('select');throw new Error(t('drawingChanged'))}
    if(!translation.ids.length)throw new Error(t('moveChoose'))
    const point=parseDraftCoordinate(raw,translation.base??[0,0]);$('command-input').value=''
    if(!translation.base){translation.base=point;cursor=point;updateTranslationHint();render();return}
    const task=translation;translation=null;await commitTranslation(task,point);return
  }
  if(modification&&/^@?[+\-.\d]/.test(raw)){$('command-input').value='';await addModificationPoint(parseDraftCoordinate(raw,modification.points.at(-1)));return}
  if(drafting&&/^(?:C|CLOSE)$/i.test(raw)){await applyDraftInput(null,{close:true});$('command-input').value='';return}
  if(drafting&&/^(?:F|FINISH|DONE)$/i.test(raw)){await applyDraftInput(null,{finish:true});$('command-input').value='';return}
  if(drafting&&/^(?:U|BACK)$/i.test(raw)){undoDraftPoint();$('command-input').value='';return}
  if(drafting&&/^(?:ESC|CANCEL)$/i.test(raw)){setTool('select');$('command-input').value='';return}
  if(drafting&&isDraftPointInput(raw)){await applyDraftInput(raw,{coordinate:true});$('command-input').value='';return}
  const polygonCommand=/^(?:POL|POLYGON)\s+(\S+)(?:\s+(\S+))?$/i.exec(raw)
  if(polygonCommand){
    const sides=Number(polygonCommand[1]),modeToken=String(polygonCommand[2]??'INSCRIBED').toUpperCase(),polygonMode=({I:'inscribed',INSCRIBED:'inscribed',C:'circumscribed',CIRCUMSCRIBED:'circumscribed',E:'edge',EDGE:'edge'})[modeToken]
    if(!Number.isInteger(sides)||sides<3||sides>360)throw new Error(i18n.locale==='zh'?'正多边形边数必须是 3 到 360 的整数':'POLYGON sides must be an integer from 3 to 360')
    if(!polygonMode)throw new Error(i18n.locale==='zh'?'正多边形模式必须是 INSCRIBED、CIRCUMSCRIBED 或 EDGE':'POLYGON mode must be INSCRIBED, CIRCUMSCRIBED, or EDGE')
    $('polygon-sides').value=String(sides);$('polygon-mode').value=polygonMode;$('command-input').value='';setTool('polygon');return
  }
  const drawCommands={LINE:'line',PLINE:'polyline',POLYLINE:'polyline',CIRCLE:'circle',CIRCLE2P:'circle',CIRCLE3P:'circle',CIRCLETTR:'circle',ARC:'arc',ARC3P:'arc',ELLIPSE:'ellipse',ELLIPSEARC:'ellipse',POLYGON:'polygon',SPLINE:'spline',HATCH:'hatch',DIMALIGNED:'dimension',DIMLINEAR:'dimension',DIMRADIUS:'dimension',DIMDIAMETER:'dimension',DIMANGULAR:'dimension',DIMANGULAR3P:'dimension',LEADER:'leader',LE:'leader',RAY:'ray',XLINE:'xline',POINT:'point',RECTANGLE:'rectangle'}
  const drawCommand=raw.toUpperCase()
  if(drawCommands[drawCommand]){
    if(drawCommand.startsWith('CIRCLE'))$('circle-mode').value=drawCommand==='CIRCLE2P'?'2-point':drawCommand==='CIRCLE3P'?'3-point':drawCommand==='CIRCLETTR'?'tangent-tangent-radius':'center-radius'
    if(drawCommand.startsWith('ARC'))$('arc-mode').value=drawCommand==='ARC3P'?'3-point':'center-start-end'
    if(drawCommand.startsWith('ELLIPSE'))$('ellipse-mode').value=drawCommand==='ELLIPSEARC'?'arc':'full'
    if(drawCommand.startsWith('DIM'))$('dimension-type').value=({DIMALIGNED:'ALIGNED',DIMLINEAR:'ROTATED',DIMRADIUS:'RADIUS',DIMDIAMETER:'DIAMETER',DIMANGULAR:'ANGULAR_3_POINT',DIMANGULAR3P:'ANGULAR_3_POINT'})[drawCommand]
    $('command-input').value='';setTool(drawCommands[drawCommand]);return
  }
  if(drawCommand==='BREAK'){
    const selected=selectedIds().length===1?doc().getObject(selectedIds()[0]):null
    const definition=getKJModificationDefinition(selected?.type==='CIRCLE'||(['LWPOLYLINE','POLYLINE'].includes(selected?.type)&&selected?.payload.closed===true)?'break-two-point':'break')
    $('command-input').value='';await beginModification(definition.id);return
  }
  const [name,...values]=raw.split(/[\s,]+/),command=({CP:'COPY'})[name.toUpperCase()]??name.toUpperCase();$('command-input').value=''
  const interactiveModification=getKJInteractiveModificationDefinition(command)
  if(interactiveModification){const presetValues=parseKJModificationCommandValues(interactiveModification.id,values,i18n.locale==='zh'?'zh':'en');await beginModification(interactiveModification.id,{presetValues});return}
  const modificationDefinition=KJ_MODIFICATION_DEFINITIONS.find(definition=>definition.command===command)
  if(modificationDefinition){await beginModification(modificationDefinition.id);return}
  if((command==='MOVE'||command==='COPY')&&!values.length){setTool(command.toLowerCase());canvas.focus();return}
  if(command==='FIT'){fit();message(i18n.locale==='zh'?'已显示全图':'View fitted');return}if(command==='UNDO'||command==='REDO'){await execute(command);return}
  if(command==='LTSCALE'){if(values.length!==1||!Number.isFinite(Number(values[0]))||Number(values[0])<=0)throw new Error(i18n.locale==='zh'?'LTSCALE 需要一个正数':'LTSCALE expects one positive number');await execute('SETVAR',{name:'LTSCALE',value:Number(values[0])});return}
  if(command==='POLAR'){
    const mode=String(values[0]??'').toUpperCase();let enabled=!polarEnabled,angle=polarAngle
    if(mode==='ON'||mode==='OFF'){if(values.length>2)throw new Error(i18n.locale==='zh'?'POLAR 需要 ON|OFF，以及可选的 0 到 180 度角度':'POLAR expects ON|OFF and an optional angle from 0 to 180 degrees');enabled=mode==='ON';if(values[1]!==undefined)angle=Number(values[1])}
    else if(values.length){if(values.length!==1)throw new Error(i18n.locale==='zh'?'POLAR 需要一个角度，或 ON|OFF 后跟可选角度':'POLAR expects an angle, or ON|OFF followed by an optional angle');enabled=true;angle=Number(values[0])}
    if(!Number.isFinite(angle)||angle<=0||angle>180)throw new Error(i18n.locale==='zh'?'POLAR 角度必须大于 0 且不超过 180 度':'POLAR angle must be greater than 0 and at most 180 degrees')
    await execute('POLAR',{enabled,angleIncrement:angle});return
  }
  if(command==='MOVE'||command==='COPY'){requireSelection();if(values.length!==2||values.some(value=>!Number.isFinite(Number(value))))throw new Error(t('translationNumbers'));const [dx,dy]=values.map(Number);const result=(await execute(command,{ids:selectedIds(),dx,dy})).result;if(command==='COPY'&&Array.isArray(result))replaceSelection(result.map(row=>row.id).filter(Boolean));setTool('select');refresh();return}
  if(command==='ROTATE'){requireSelection();await execute(command,{ids:selectedIds(),angle:Number(values[0]??0)*Math.PI/180,center:[0,0]});return}
  if(command==='ERASE'||command==='DELETE'){requireSelection();await execute('ERASE',{ids:selectedIds()});return}
  if(command==='LENGTH'||command==='AREA'){await query(command,{ids:[requireSelection().id]});return}
  throw new Error(`${i18n.locale==='zh'?'未知命令。绘图和修改菜单列出可用工具；也可输入':'Unknown command. Use the Drawing / Modification menus, or type'} LINE, PLINE, CIRCLE, ARC, ELLIPSE, POLYGON, SPLINE, HATCH, DIMALIGNED, MOVE, COPY, ARRAYPOLAR, TRIM, FILLET, UNDO, FIT.`)
}
async function run(work){if(busy)return busyNotice();busy=true;workbench.setAttribute('aria-busy','true');try{await work();return true}catch(e){const text=e.cause?.message??e.message;message(text);$('hint').textContent=text;workbench.dataset.lastError=text;return false}finally{busy=false;workbench.setAttribute('aria-busy','false')}}
async function freshSample(){
  const specimen=SHOWCASE_SPECIMENS[REQUESTED_SAMPLE_ID]??(/^specimen-[a-z0-9-]+$/.test(REQUESTED_SAMPLE_ID??'')?REQUESTED_SAMPLE_ID.slice('specimen-'.length):null)
  if(specimen){
    const source=new URL(`docs/latest/showcase/assets/${specimen}.kjd`,location.href)
    const response=await fetch(source)
    if(!response.ok)throw new Error(`Showcase drawing unavailable: ${specimen}`)
    const next=createKJDrawSDK({documentAuthority:authority,solidAuthority})
    registerShowcaseCommand(next)
    const drawing=await next.readDocument(await response.text(),{format:'KJD'})
    const project=KJProjectSession.create({sdk:next,title:specimen,documents:[drawing],metadata:{synthetic:true,showcaseSpecimen:specimen}})
    applyOpenedProject(project,next,`${specimen}.kjd`)
    message(i18n.locale==='zh'?'公开案例已加载为可编辑图纸':'Public case loaded as an editable drawing')
    return
  }
  projectFileBinding=null;setTool('select');rejectPendingPlan();workbench.dataset.demoState='loading';workbench.setAttribute('aria-busy','true');message(i18n.locale==='zh'?'正在生成公开行业样例…':'Building public industry samples…');const next=createKJDrawSDK({documentAuthority:authority,solidAuthority});registerShowcaseCommand(next);const showcase=await createSample(next),industry=await createIndustrySamples(next),documents=[showcase,...industry],activeDocumentId=documents.some(drawing=>drawing.id===REQUESTED_SAMPLE_ID)?REQUESTED_SAMPLE_ID:'sample-site-plan';session?.destroy();sdk=next;session=KJProjectSession.create({sdk,id:'kjdraw-industry-samples',title:'KJDraw industry sample library',documents,activeDocumentId,metadata:{synthetic:true,industries:['energy','civil','architecture','transportation','mechanical']}});replaceSelection();measurement=null;invalidatePlan();setCanonicalIntent();$('file-state').textContent=t('memory');populateSampleSelector();refresh();fit();workbench.dataset.demoState='ready';workbench.setAttribute('aria-busy','false');message(i18n.locale==='zh'?`公开行业样例已就绪 · 当前 ${visibleEntities().length.toLocaleString()} 个可编辑对象`:`Public industry samples ready · ${visibleEntities().length.toLocaleString()} editable objects in view`)
}
function download(content,name,type){const url=URL.createObjectURL(new Blob([content],{type}));const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}
function applyOpenedProject(project,next,fileName,{converted=false}={}){
  const previous={sdk,session,projectFileBinding,selection:selectedIds(),measurement,fileState:$('file-state').textContent,demoState:workbench.dataset.demoState,topFileName:$('top-file-name').textContent,drawingTitle:$('drawing-title').textContent}
  sdk=next;session=project;projectFileBinding=null
  try{
    replaceSelection();measurement=null;setCanonicalIntent();setTool('select',{paint:false});$('file-state').textContent=converted?(i18n.locale==='zh'?'已由服务转换':'Converted by provider'):(i18n.locale==='zh'?'已在本地打开':'Opened locally');populateSampleSelector();refresh({fitOnOpen:true});$('top-file-name').textContent=fileName;$('drawing-title').textContent=converted?fileName:documentTitle(project.activeDocument);workbench.dataset.demoState='ready';invalidatePlan()
  }catch(error){
    sdk=previous.sdk;session=previous.session;projectFileBinding=previous.projectFileBinding;measurement=previous.measurement;$('file-state').textContent=previous.fileState;workbench.dataset.demoState=previous.demoState;$('top-file-name').textContent=previous.topFileName;$('drawing-title').textContent=previous.drawingTitle
    try{replaceSelection(previous.selection);populateSampleSelector();refresh();fit()}catch{}
    try{project.destroy()}catch{}
    throw error
  }
  try{previous.session?.destroy()}catch{}
}
let dxfRead=null
const largeDxfLimits=Object.freeze({maxBytes:64*1024*1024,maxEntities:1_000_000,maxTags:8_000_000})
async function confirmLargeDxf(file){
  const zh=i18n.locale==='zh',size=(file.size/1024/1024).toFixed(1)+' MiB'
  return requestLocalCommand({
    title:zh?'打开大型 DXF？':'Open large DXF?',
    description:zh
      ? `${file.name} · ${size}。仅为这次打开启用本地 Worker 和 JavaScript 文档模式。上限 64 MiB、100 万图元、800 万标签。可能占用数 GB 内存，请先保存工作，只打开可信文件。`
      : `${file.name} · ${size}. This file will use a local worker and JavaScript document mode. Limits for this open are 64 MiB, 1 million entities and 8 million tags. It can use several GB of memory. Save your work first and only open trusted files.`,
    submitLabel:zh?'仅本次打开':'Open once',
  })
}
async function readPlaygroundDxf(next,file,large=false){
  dxfRead?.abort()
  const controller=new AbortController(),preview=createDxfPreview(canvas,canvasRenderer.theme)
  dxfRead=controller
  const cancel=()=>controller.abort()
  window.addEventListener('pagehide',cancel,{once:true})
  try{
    const drawing=await next.readDocument(file,{
      format:'DXF',signal:controller.signal,onDxfPreview:preview.push,
      ...(large?{dxfWorker:true,limits:largeDxfLimits}:{}),
      onProgress({phase,completed,total}){
        if(controller.signal.aborted)return
        const zh=i18n.locale==='zh'
        const label=phase==='source'?(zh?'正在读取 DXF':'Reading DXF'):phase==='parse'?(zh?'正在解析 DXF':'Parsing DXF'):(zh?'正在构建图纸':'Building drawing')
        if(phase==='import'&&total&&completed===total){
          message(zh?'正在整理图纸 · Esc 取消':'Finalizing drawing · Esc cancels')
          return
        }
        const amount=total?Math.floor(completed/total*100)+'%':completed.toLocaleString()
        message(`${label} · ${amount} · ${zh?'Esc 取消':'Esc cancels'}`)
      },
    })
    try{
      controller.signal.throwIfAborted()
      message(i18n.locale==='zh'?'正在建立空间索引 · Esc 取消':'Indexing drawing · Esc cancels')
      await canvasRenderer.prepareDocument(drawing,{spaceId:null,signal:controller.signal})
      controller.signal.throwIfAborted()
    }catch(error){next.closeDocument(drawing.id);throw error}
    return drawing
  }catch(error){
    if(!controller.signal.aborted)throw error
    if(dxfRead===controller)message(i18n.locale==='zh'?'已取消打开':'Open cancelled')
    return null
  }finally{
    if(dxfRead===controller)dxfRead=null
    window.removeEventListener('pagehide',cancel)
    preview.dispose()
  }
}
async function openFile(file){
  if(!file)return
  const name=file.name.toLowerCase(),dxf=name.endsWith('.dxf')
  const large=file.size>20*1024*1024
  if(large&&(!dxf||file.size>largeDxfLimits.maxBytes))throw new Error('Playground file limit exceeded')
  if(large&&!await confirmLargeDxf(file))return
  setTool('select')
  rejectPendingPlan()
  // Match the browser Worker threshold. Keep a single editable graph for
  // worker-sized DXFs. Only explicit consent expands the import budgets.
  const workerSizedDxf=dxf&&file.size>=1024*1024&&typeof Worker==='function'
  const createSessionSdk=singleStore=>{
    const next=createKJDrawSDK({documentAuthority:singleStore?undefined:authority,solidAuthority})
    registerShowcaseCommand(next)
    return next
  }
  let next=createSessionSdk(large||workerSizedDxf),project
  if(name.endsWith('.kjp'))project=await KJProjectSession.open(new Uint8Array(await file.arrayBuffer()),{sdk:next})
  else {
    let drawing
    if(dxf){
      try{drawing=await readPlaygroundDxf(next,file,large)}
      catch(error){
        // A compact DXF can exceed the entity or tag limit before the byte limit.
        // The file registry preserves the native validation error as its cause.
        const reason=error?.code==='KJFILE_ADAPTER_FAILED'&&error.details?.adapterId==='kanjie.dxf.ascii'&&error.details.format==='DXF'
          ?error.cause:error
        if(large||reason?.code!=='KJDOCUMENT_INVALID'||!/^DXF (?:tag|entity) count exceeds the [0-9]+ read limit$/.test(reason.message))throw error
        if(!await confirmLargeDxf(file))return
        next=createSessionSdk(true)
        drawing=await readPlaygroundDxf(next,file,true)
      }
    }else drawing=await next.readDocument(await file.text(),{format:'KJD'})
    if(!drawing)return
    project=KJProjectSession.create({sdk:next,title:file.name,documents:[drawing]})
  }
  applyOpenedProject(project,next,file.name);message(i18n.locale==='zh'?'文件已在当前工作区打开':'File opened in the current workspace')
}
async function openDwgFile(file){
  if(!file)return
  let endpoint=dwgSettingsUI.getEndpoint()
  if(!endpoint)endpoint=await dwgSettingsUI.openSettings({fileName:file.name,requireEndpoint:true})
  if(!endpoint){message(i18n.locale==='zh'?'尚未配置 DWG 转换服务，当前图纸未更改':'No DWG conversion service is configured. The current drawing was not changed.');return}
  const controller=new AbortController(),retry=()=>run(()=>openDwgFile(file))
  dwgSettingsUI.begin(file.name,controller,retry)
  try{
    dwgSettingsUI.phase('validate')
    const provider=createPlaygroundDwgProvider({endpoint,onTransportPhase:phase=>dwgSettingsUI.phase(phase)})
    if(!Number.isFinite(file.size)||file.size<1)throw new Error(i18n.locale==='zh'?'DWG 文件为空。':'The DWG file is empty.')
    if(file.size>provider.limits.maxSourceBytes)throw new Error(i18n.locale==='zh'?`Playground 的 DWG 上限为 ${Math.round(provider.limits.maxSourceBytes/1024/1024)} MiB。`:`The Playground DWG limit is ${Math.round(provider.limits.maxSourceBytes/1024/1024)} MiB.`)
    const sourceBytes=new Uint8Array(await file.arrayBuffer())
    const next=createKJDrawSDK({documentAuthority:authority,solidAuthority,dwgConversionProvider:provider});registerShowcaseCommand(next)
    const drawing=await next.readDocument(sourceBytes,{format:'DWG',targetFormat:'DXF',fileName:file.name,signal:controller.signal,onConversionProgress:()=>dwgSettingsUI.phase('convert')})
    dwgSettingsUI.phase('import')
    const provenance=getDwgConversionProvenance(drawing)
    if(!provenance)throw new Error('DWG conversion provenance is missing.')
    const warnings=[...provenance.warnings,...provenance.approximations],assetPath=`imports/${provenance.sourceSha256}.dwg`
    const report={schema:'com.kanjie.kjdraw.dwg-import@1',importedAt:new Date().toISOString(),source:{name:provenance.sourceName,sha256:provenance.sourceSha256,bytes:provenance.sourceBytes,dwgVersion:provenance.sourceVersion,assetPath},provider:{id:provenance.provider.id,locality:provenance.provider.locality,...(provenance.provider.version?{version:provenance.provider.version}:{})},output:{format:provenance.target,sha256:provenance.targetSha256,bytes:provenance.targetBytes,editable:true,entities:drawing.listEntities().length},warnings:[...provenance.warnings],approximations:[...provenance.approximations],diagnostics:provider.lastDiagnostics.diagnostics,potentialApproximation:true}
    const {diagnostics:_diagnostics,...summary}=report
    const project=KJProjectSession.create({sdk:next,title:file.name,documents:[drawing],metadata:{imports:[summary]}})
    project.assets.set(assetPath,sourceBytes)
    project.diagnostics.set(`imports/${provenance.sourceSha256}.json`,JSON.stringify(report))
    applyOpenedProject(project,next,file.name,{converted:true});dwgSettingsUI.complete();hideFileOpenError()
    const warningText=i18n.locale==='zh'?'图纸经所配置的 provider 转换，部分 DWG 对象可能为近似结果。':'The drawing was converted by the configured provider; some DWG objects may be approximated.'
    message(`${i18n.locale==='zh'?'DWG 已导入为可编辑图形':'DWG imported as editable geometry'} · ${drawing.listEntities().length.toLocaleString()} ${i18n.locale==='zh'?'个对象':'entities'} · ${warningText}${warnings.length?` ${i18n.locale==='zh'?'服务警告':'Provider warnings'}: ${warnings.length}`:''}`)
  }catch(error){
    if(controller.signal.aborted||error?.name==='AbortError'){dwgSettingsUI.complete();message(dwgSettingsUI.cancelledMessage());return}
    const detail=error?.cause?.cause?.message??error?.cause?.message??error?.message??String(error)
    dwgSettingsUI.fail(new Error(detail));message(`${i18n.locale==='zh'?'DWG 转换失败，当前图纸未更改。':'DWG conversion failed. The current drawing was not changed.'} ${detail}`)
  }
}
let failedFileName='',failedFileLimit=0
function fileOpenFailure(name){
  if(failedFileLimit)return i18n.locale==='zh'
    ? `无法打开“${name}”。文件超过 ${failedFileLimit} MiB 上限。当前图纸未更改。`
    : `Could not open “${name}”. The file exceeds the ${failedFileLimit} MiB limit. The current drawing was not changed.`
  return i18n.locale==='zh'?`无法打开“${name}”。文件内容无效或不受支持；当前图纸未更改。请检查文件后重试。`:`Could not open “${name}”. Its contents are invalid or unsupported. The current drawing was not changed. Check the file and try again.`}
function hideFileOpenError(){$('file-open-error').hidden=true;failedFileName='';failedFileLimit=0}
function showFileOpenError(file){
  failedFileName=file?.name||''
  const limit=failedFileName.toLowerCase().endsWith('.dxf')?64:20
  failedFileLimit=file?.size>limit*1024*1024?limit:0
  const text=fileOpenFailure(failedFileName||(i18n.locale==='zh'?'所选文件':'the selected file'));$('file-open-error-message').textContent=text;$('file-open-error').hidden=false;return text}
async function openFileWithFeedback(file){
  if(!file)return
  if(file.name.toLowerCase().endsWith('.dwg'))return openDwgFile(file)
  try{await openFile(file);hideFileOpenError()}
  catch{throw new Error(showFileOpenError(file))}
}
function chooseFile(){if(busy)return busyNotice();setTool('select');$('file-input').click()}
$('open').onclick=chooseFile
$('dwg-provider-settings').onclick=()=>{if(busy)return busyNotice();void dwgSettingsUI.openSettings()}
$('file-open-retry').onclick=()=>{hideFileOpenError();$('open').focus();chooseFile()}
$('file-open-dismiss').onclick=()=>{hideFileOpenError();$('open').focus()}
function setPanelOpen(name,open){const className=name==='layers'?'layers-open':'inspector-open',button=$(name==='layers'?'toggle-layers':'toggle-inspector');workbench.classList.toggle(className,open);button.classList.toggle('active',open);button.setAttribute('aria-pressed',String(open))}
function initializeAgentWindow(){
  const launcher=$('ai-assistant-launcher'),panel=$('ai-chat-window'),handle=$('ai-chat-drag-handle'),hide=$('ai-chat-hide'),content=$('ai-chat-content'),storageKey='kjdraw.ai-window.v1'
  document.body.classList.toggle('ai-surface',AI_SURFACE)
  let saved={open:false,left:null,top:null},drag=null
  try{const value=JSON.parse(localStorage.getItem(storageKey)??'null');if(value&&typeof value==='object')saved={open:value.open===true,left:Number.isFinite(value.left)?value.left:null,top:Number.isFinite(value.top)?value.top:null}}catch{}
  const bounds=()=>{
    const padding=8
    // A saved desktop position can sit on top of the wrapped mobile ribbon.
    // Keep the ribbon accessible when there is room for the composer below it.
    const narrow=!AI_SURFACE&&innerWidth<=780
    const header=narrow?Math.ceil(document.querySelector('.site-header')?.getBoundingClientRect().bottom??0):0
    const ribbon=narrow?Math.ceil(workbench.querySelector('.cad-ribbon')?.getBoundingClientRect().bottom??0):0
    const topSafe=Math.max(52,header+padding,innerHeight-ribbon>=330?ribbon+padding:0)
    const bottomSafe=narrow?padding:136
    panel.style.maxHeight=narrow?`calc(100dvh - ${topSafe+bottomSafe}px)`:''
    const rect=panel.getBoundingClientRect()
    return{width:rect.width,height:rect.height,minLeft:padding,maxLeft:Math.max(padding,innerWidth-rect.width-padding),minTop:topSafe,maxTop:Math.max(topSafe,innerHeight-bottomSafe-rect.height)}
  }
  const place=(left,top)=>{const limit=bounds(),nextLeft=Math.max(limit.minLeft,Math.min(limit.maxLeft,Number.isFinite(left)?left:limit.maxLeft-66)),nextTop=Math.max(limit.minTop,Math.min(limit.maxTop,Number.isFinite(top)?top:limit.maxTop));panel.style.left=`${Math.round(nextLeft)}px`;panel.style.top=`${Math.round(nextTop)}px`;return{left:Math.round(nextLeft),top:Math.round(nextTop)}}
  const current=()=>({left:Number.parseFloat(panel.style.left),top:Number.parseFloat(panel.style.top)})
  const persist=open=>{const position=current();saved={open,...position};try{localStorage.setItem(storageKey,JSON.stringify(saved))}catch{}}
  const setOpen=(open,{focus=true}={})=>{
    panel.hidden=!open;launcher.setAttribute('aria-expanded',String(open))
    if(open){const position=place(saved.left,saved.top);saved={open,...position};if(focus)handle.focus()}
    else if(focus)launcher.focus()
    persist(open)
  }
  launcher.onclick=()=>setOpen(panel.hidden)
  hide.onclick=()=>setOpen(false)
  handle.onpointerdown=event=>{if(event.button!==0||event.target.closest('button'))return;event.preventDefault();const position=current();drag={pointerId:event.pointerId,x:event.clientX,y:event.clientY,left:position.left,top:position.top};handle.setPointerCapture(event.pointerId)}
  handle.onpointermove=event=>{if(drag?.pointerId!==event.pointerId)return;place(drag.left+event.clientX-drag.x,drag.top+event.clientY-drag.y);persist(true)}
  const finishDrag=event=>{if(drag?.pointerId!==event.pointerId)return;drag=null;persist(true)}
  handle.onpointerup=finishDrag;handle.onpointercancel=finishDrag;handle.onlostpointercapture=()=>{if(drag){drag=null;persist(true)}}
  handle.onkeydown=event=>{const movement={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]}[event.key];if(!movement)return;event.preventDefault();const position=current(),step=event.shiftKey?0.25:1;place(position.left+movement[0]*step,position.top+movement[1]*step);persist(true)}
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||panel.hidden||document.querySelector('dialog[open]'))return
    const settings=content.querySelector('.chat-settings')
    if(settings&&!settings.hidden)$('chat-settings-cancel')?.click()
    else setOpen(false)
    event.preventDefault();event.stopImmediatePropagation()
  },true)
  window.addEventListener('resize',()=>{if(!panel.hidden){const position=current();saved={open:true,...place(position.left,position.top)};persist(true)}})
  panel.hidden=false;saved={...saved,...place(saved.left,saved.top)};panel.hidden=true;setOpen(AI_SURFACE||saved.open,{focus:false})
  return{setOpen}
}
$('open-agent-sample').onclick=()=>activateDrawing(SHOWCASE_DOCUMENT_ID)
$('toggle-layers').onclick=()=>{const open=!workbench.classList.contains('layers-open');if(open&&window.innerWidth<=780)setPanelOpen('inspector',false);setPanelOpen('layers',open);resize()}
$('toggle-inspector').onclick=()=>{const open=!workbench.classList.contains('inspector-open');if(open&&window.innerWidth<=780)setPanelOpen('layers',false);setPanelOpen('inspector',open);resize()}
$('close-layers').onclick=()=>{$('toggle-layers').click();$('toggle-layers').focus()}
$('close-inspector').onclick=()=>{$('toggle-inspector').click();$('toggle-inspector').focus()}
$('show-all-layers').onclick=()=>run(async()=>{for(const layer of doc().getTable('layers').records)if(layer.payload.visible===false||layer.payload.frozen)await execute('LAYERUPDATE',{id:layer.id,patch:{visible:true,frozen:false}})})
$('sample-select').onchange=e=>activateDrawing(e.target.value)
function selectSidePanel(name){workbench.dataset.activePanel=name;for(const button of document.querySelectorAll('.right-tabs [data-panel]')){const active=button.dataset.panel===name;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active))}for(const view of document.querySelectorAll('[data-panel-view]'))view.hidden=view.dataset.panelView!==name}
for(const tab of document.querySelectorAll('.right-tabs [data-panel]'))tab.onclick=()=>selectSidePanel(tab.dataset.panel)
$('file-input').onchange=e=>run(async()=>{try{await openFileWithFeedback(e.target.files[0])}finally{e.target.value=''}})
for(const eventName of ['dragenter','dragover'])$('drop-zone').addEventListener(eventName,e=>{e.preventDefault();$('drop-zone').classList.add('dragging')})
for(const eventName of ['dragleave','drop'])$('drop-zone').addEventListener(eventName,e=>{e.preventDefault();$('drop-zone').classList.remove('dragging')})
$('drop-zone').addEventListener('drop',e=>run(()=>openFileWithFeedback(e.dataTransfer?.files?.[0])))
$('snapshot').onclick=()=>{const record=session.createSnapshot(`Snapshot ${session.snapshotLedger.length+1}`);$('file-state').textContent=i18n.locale==='zh'?'内存中已修改':'Modified in memory';message(i18n.locale==='zh'?`工程快照已创建 · ${record.documents.length} 张图纸`:`Project snapshot created · ${record.documents.length} drawing${record.documents.length===1?'':'s'}`)}
const formatBytes=value=>value<1024?`${value} B`:value<1024*1024?`${(value/1024).toFixed(1)} KiB`:`${(value/1024/1024).toFixed(1)} MiB`
async function packageProject(){return session.package()}
async function saveProject(){const bytes=await packageProject();download(bytes,'kjdraw-project.kjp','application/zip');message(i18n.locale==='zh'?`KJP 已生成（${formatBytes(bytes.length)}）· 包含工程内全部图纸`:`KJP generated (${formatBytes(bytes.length)}) · includes every project drawing`);return bytes}
async function saveAgentDocument(format='KJP'){
  if(format==='KJP')return saveProject()
  const content=await sdk.writeDocument(doc(),format==='DXF'?{format:'DXF',version:'2018'}:{format:'KJD'})
  download(content,format==='DXF'?'drawing.dxf':'drawing.kjd',format==='DXF'?'application/dxf':'application/json')
  message(i18n.locale==='zh'?`${format} 已生成并请求下载`:`${format} generated and download requested`)
  return content
}
async function verifyAgentReopen(){
  const source=doc(),fingerprint=source.fingerprint(),entityCount=source.listEntities().length
  const kjd=await sdk.writeDocument(source,{format:'KJD'}),dxf=await sdk.writeDocument(source,{format:'DXF',version:'2018'})
  const probe=createKJDrawSDK(),reopenedKjd=await probe.readDocument(kjd,{format:'KJD'}),reopenedDxf=await probe.readDocument(dxf,{format:'DXF'})
  if(!reopenedKjd.validate().valid||reopenedKjd.id!==source.id||reopenedKjd.revision!==source.revision||reopenedKjd.fingerprint()!==fingerprint)throw new Error('KJD reopen mismatch.')
  if(!reopenedDxf.validate().valid||reopenedDxf.listEntities().length!==entityCount)throw new Error('DXF reopen mismatch.')
  const text=i18n.locale==='zh'?`KJD 与 DXF 重开验证通过 · ${entityCount.toLocaleString()} 个对象`:`KJD and DXF reopen verified · ${entityCount.toLocaleString()} entities`
  message(text);return{message:text,kjdBytes:typeof kjd==='string'?new TextEncoder().encode(kjd).length:kjd.byteLength,dxfBytes:typeof dxf==='string'?new TextEncoder().encode(dxf).length:dxf.byteLength,entityCount}
}
$('save').onclick=()=>run(saveProject)
function localProjectName(){const base=String(session?.title||'kjdraw-project').trim().replace(/[<>:"/\\|?*\u0000-\u001f]+/g,'-').replace(/[. ]+$/g,'').slice(0,120)||'kjdraw-project';return base.toLowerCase().endsWith('.kjp')?base:base+'.kjp'}
async function saveLocalProject(){
  const bytes=await packageProject()
  try{
    const binding=projectFileBinding??await BrowserKjpFileBinding.chooseSave(localProjectName())
    const saved=await binding.write(bytes);projectFileBinding=binding;session.markSaved();$('top-file-name').textContent=saved.name;$('file-state').textContent=i18n.locale==='zh'?'已保存到本地':'Saved locally'
    message(i18n.locale==='zh'?'已安全保存 '+saved.name+'（'+formatBytes(saved.bytes)+'）':'Saved '+saved.name+' safely ('+formatBytes(saved.bytes)+')')
    return saved
  }catch(error){
    if(error?.code==='KJFILE_CONFLICT')throw new Error(i18n.locale==='zh'?'本地工程已在 KJDraw 外被修改。请重新打开文件，或下载 KJP 副本后另存。':'The local project changed outside KJDraw. Reopen it, or download a KJP copy and save it elsewhere.')
    throw error
  }
}
const localSave=$('save-local');localSave.hidden=!BrowserKjpFileBinding.supported();localSave.onclick=()=>run(saveLocalProject)
outputControls=createOutputControls({getContext:()=>({sdk,document:doc()}),locale:()=>i18n.locale,select:$('output-layout'),request:requestLocalCommand,run,execute,download,message,currentBounds:()=>{const a=world([0,height]),b=world([width,0]);return [a[0],a[1],b[0],b[1]]},title:documentTitle})
const hotkeySettingsUI=createHotkeySettingsUI({
  locale:()=>i18n.locale,
  getSettings:()=>hotkeySettings,
  onApply:settings=>{hotkeySettings=settings;message(i18n.locale==='zh'?'快捷键设置已生效':'Keyboard shortcuts updated')},
  getSnapSettings:()=>getDocumentSnapSettings(doc()),
  onApplySnap:async settings=>{await execute('SNAPSETTINGS',{modes:settings.modes,radius:settings.aperture});message(i18n.locale==='zh'?'对象捕捉设置已生效':'Object snap settings updated')},
})
$('settings').onclick=()=>hotkeySettingsUI.open()
$('page-setup').onclick=outputControls.setup
$('dimension-styles').onclick=()=>run(manageDimensionStyles)
$('text-styles').onclick=()=>run(manageTextStyles)
$('export-svg').onclick=outputControls.svg
$('export-png').onclick=outputControls.png
$('print-drawing').onclick=outputControls.print
$('export').onclick=()=>run(async()=>{const text=await sdk.writeDocument(doc(),{format:'DXF',version:'2018'});download(text,'drawing.dxf','application/dxf');message(i18n.locale==='zh'?'ASCII DXF 2018 已下载 · 由核心适配器生成':'ASCII DXF 2018 downloaded · generated by the core adapter')})
$('undo').onclick=()=>run(()=>execute('UNDO'));$('redo').onclick=()=>run(()=>execute('REDO'))
$('fit-ribbon').onclick=fit
$('move-selection').onclick=()=>{setTool('move');canvas.focus()}
$('copy-selection').onclick=()=>{setTool('copy');canvas.focus()}
$('rotate-selection').onclick=()=>run(()=>transformSelection('ROTATE'))
$('offset-selection').onclick=()=>run(()=>transformSelection('OFFSET'))
$('delete-selection').onclick=()=>run(()=>{requireSelection();return execute('ERASE',{ids:selectedIds()})})
function startMeasurement(){
  const mode=$('measure-mode').value
  if(mode==='length'||mode==='area')return query(mode.toUpperCase(),{ids:[requireSelection().id]})
  if(mode==='radius'){
    const entity=requireSelection()
    if(!['CIRCLE','ARC'].includes(entity.type)||!Number.isFinite(entity.payload.radius))throw new Error(i18n.locale==='zh'?'半径测量需要选择圆或圆弧。':'Radius measurement requires a selected circle or arc.')
    presentMeasurement('RADIUS',{id:entity.id,radius:entity.payload.radius});return
  }
  setTool('measure');canvas.focus()
}
$('measure-mode').onchange=()=>{if(tool==='measure')setTool('select')}
$('measure-entity').onclick=()=>run(startMeasurement)
$('inspect-drawing')?.addEventListener('click', () => {
  if (busy || !sdk || !doc()) return
  const owner = sdk
  openDrawingInspection({
    root: workbench, getDocument: () => sdk === owner ? doc() : null,
    getSelection: () => [...selection], locale: i18n.locale === 'zh' ? 'zh-CN' : 'en',
    backend: sdk.contourBackend,
    ...(REQUESTED_SPACE === 'paper' ? {} : { apply: async request => {
      if (busy) throw new Error(i18n.locale === 'zh' ? '请等待当前命令完成。' : 'Wait for the current command to finish.')
      busy = true
      workbench.setAttribute('aria-busy', 'true')
      try {
        return await execute(request.operation === 'offset' ? 'CONTOUROFFSET' : 'CONTOURBOOLEAN',
          request, { expectedRevision: request.expectedRevision })
      } finally {
        busy = false
        workbench.setAttribute('aria-busy', 'false')
      }
    } }),
  })
})
function submitTypedCommand(){
  const command=expandConfiguredAlias($('command-input').value.trim()).toUpperCase()
  if(!drafting&&!modification&&!boundaryEdit&&!fence&&(command==='PAGESETUP'||command==='PRINT')){$('command-input').value='';(command==='PAGESETUP'?outputControls.setup:outputControls.print)();return}
  run(runTypedCommand)
}
function invokeConfiguredCommand(command){$('command-input').value=command;submitTypedCommand()}
$('run-command').onclick=submitTypedCommand
$('command-input').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();submitTypedCommand()}}
$('new-layer').onclick=()=>run(async()=>{const linetypes=doc().getTable('linetypes').records,values=await requestLocalCommand({title:t('newLayer'),fields:[{name:'name',label:t('layerName'),value:'Design'},{name:'color',label:t('layerColor'),type:'number',value:3,min:1,max:255,step:1},{name:'linetypeId',label:t('layerLinetype'),value:doc().getTable('linetypes').currentId,options:linetypes.map(item=>[item.id,item.name])},{name:'lineweight',label:t('layerLineweight'),value:'-1',options:LAYER_LINEWEIGHTS.map(value=>[String(value),value===-1?t('byLayer'):value===0?'0.00 mm':`${(value/100).toFixed(2)} mm`])},{name:'visible',label:t('visibleLayer'),type:'checkbox',value:true,required:false},{name:'locked',label:t('lockedLayer'),type:'checkbox',value:false,required:false},{name:'frozen',label:t('freezeLayer'),type:'checkbox',value:false,required:false},{name:'current',label:t('setCurrentLayer'),type:'checkbox',value:true,required:false}]});if(!values?.name.trim())return;await execute('LAYERNEW',{name:values.name.trim(),color:Number(values.color),linetypeId:values.linetypeId,lineweight:Number(values.lineweight),visible:values.visible,locked:values.locked,frozen:values.frozen,current:values.current})})
$('new-drawing').onclick=()=>run(async()=>{const values=await requestLocalCommand({title:i18n.locale==='zh'?'新建图纸':'Create drawing',fields:[{name:'name',label:i18n.locale==='zh'?'图纸名称':'Drawing name',value:`Drawing ${session.documents.size+1}`},{name:'units',label:i18n.locale==='zh'?'绘图单位':'Drawing units',value:doc().header.units??'millimeter',options:[['millimeter','mm'],['centimeter','cm'],['meter','m'],['inch','in'],['foot','ft'],['unitless',i18n.locale==='zh'?'无单位':'Unitless']]}]});if(!values?.name.trim())return;const name=values.name.trim(),id=`drawing-${Date.now().toString(36)}`,drawing=sdk.createDocument({documentId:id,title:name,units:values.units});session.attachDocument(drawing);activateDrawing(id,{announce:false,allowBusy:true});$('file-state').textContent=i18n.locale==='zh'?'内存中已修改':'Modified in memory';message(i18n.locale==='zh'?`图纸已创建 · ${name}`:`Drawing created · ${name}`)})
$('reset').onclick=()=>run(async()=>{const accepted=await requestLocalCommand({title:i18n.locale==='zh'?'重新加载原创示例？':'Reload the original sample?',description:i18n.locale==='zh'?'当前内存中的修改将被替换。需要保留时，请先保存 KJP。':'In-memory edits will be replaced. Save a KJP first if you need to keep them.',submitLabel:i18n.locale==='zh'?'重新加载':'Reload'});if(accepted)await freshSample()})
$('snap').onclick=()=>{snapEnabled=!snapEnabled;if(!snapEnabled){snapHit=null;delete workbench.dataset.snapMode}$('snap').textContent=t(snapEnabled?'snapOn':'snapOff');$('snap').setAttribute('aria-pressed',String(snapEnabled));render()}
$('grid').onclick=()=>{gridEnabled=!gridEnabled;$('grid').textContent=t(gridEnabled?'gridOn':'gridOff');$('grid').setAttribute('aria-pressed',String(gridEnabled));render()}
function trackingGestureActive(){return Boolean(busy||drafting||modification||translation||gripDrag||dragMove||boundaryEdit||fence)}
function syncTrackingButtons(){
  $('ortho').textContent=t(orthoEnabled?'orthoOn':'orthoOff');$('ortho').setAttribute('aria-pressed',String(orthoEnabled));$('ortho').title=`${t(orthoEnabled?'orthoOn':'orthoOff')} · F8`
  $('polar').textContent=polarEnabled?(i18n.locale==='zh'?`极轴 ${polarAngle}°`:`POLAR ${polarAngle}°`):t('polarOff');$('polar').setAttribute('aria-pressed',String(polarEnabled));$('polar').title=`${t(polarEnabled?'polarOn':'polarOff')} · ${polarAngle}° · F10`;$('polar').dataset.angle=String(polarAngle)
}
function toggleTracking(mode){
  if(trackingGestureActive()){const text=t(mode==='POLAR'?'polarBusy':'interactionChanged');message(text);$('hint').textContent=text;return}
  run(()=>execute(mode,{enabled:mode==='POLAR'?!polarEnabled:!orthoEnabled,...(mode==='POLAR'?{angleIncrement:polarAngle}:{})}))
}
$('ortho').onclick=()=>toggleTracking('ORTHO')
$('polar').onclick=()=>toggleTracking('POLAR')
$('language').onclick=()=>{const canonical=knownIntent($('agent-intent').value);i18n.toggle();if(canonical)setCanonicalIntent();$('grid').textContent=t(gridEnabled?'gridOn':'gridOff');syncTrackingButtons();$('snap').textContent=t(snapEnabled?'snapOn':'snapOff');if(sdk){populateSampleSelector();refresh();message(`${t('ready')} · ${documentTitle(doc())}`)}if(pendingPlan)displayAgentPlan(pendingPlan);if(boundaryEdit){boundaryEdit.session.setLocale(i18n.locale==='zh'?'zh':'en');updateBoundaryEditHint()}else if(translation)updateTranslationHint();else if(drafting)updateDraftHint();else if(modification)updateModificationHint();else if(tool==='select')$('hint').textContent=t('canvasHint');else if(tool==='pan')$('hint').textContent=t('panHint');else if(tool==='fence')$('hint').textContent=t('fenceHint')}
document.addEventListener('kjdraw:language',()=>{if(failedFileName)$('file-open-error-message').textContent=fileOpenFailure(failedFileName)})
for(const b of document.querySelectorAll('[data-tool]'))b.onclick=()=>{setTool(b.dataset.tool);canvas.focus()}
function planStep(title,detail){const item=document.createElement('li'),heading=document.createElement('b');heading.textContent=title;item.append(heading,document.createTextNode(detail));$('plan-steps').append(item)}
function displayAgentPlan(plan){
  const args=plan.envelope.arguments,binding=plan.record.binding
  $('plan-state').dataset.state='planned';$('plan-state').textContent=i18n.locale==='zh'?`尚未修改 · 修订 ${plan.envelope.expectedRevision} · SHA-256 ${binding.slice(0,12)}…`:`NO MUTATION · revision ${plan.envelope.expectedRevision} · SHA-256 ${binding.slice(0,12)}…`
  $('plan-steps').replaceChildren()
  planStep(`MOVE  ${args.moveIds.length}`,i18n.locale==='zh'?` 位移 ΔX ${args.dx} m / ΔY ${args.dy} m`:` · displacement ΔX ${args.dx} m / ΔY ${args.dy} m`)
  planStep(`ERASE  ${args.deleteIds.length}`,i18n.locale==='zh'?' 删除“临时工程”对象':' · remove temporary-work objects')
  planStep(`CREATE  ${args.additions.length}`,i18n.locale==='zh'?' 在“安全方案”图层新增对象':' · add objects on Safety · proposal')
  $('diff-legend').hidden=false;$('plan-details').hidden=false;$('canvas-diff').hidden=false
  $('plan-json').textContent=JSON.stringify({schema:plan.envelope.schema,schemaVersion:plan.envelope.schemaVersion,command:plan.envelope.command,mode:plan.envelope.mode,origin:plan.envelope.origin,documentId:plan.envelope.documentId,expectedRevision:plan.envelope.expectedRevision,arguments:plan.envelope.arguments,binding:{algorithm:plan.record.bindingAlgorithm,value:binding,expiresAt:plan.record.expiresAt}},null,2)
  $('confirm').disabled=false;workbench.dataset.demoState='planned';render()
}
async function previewAgentPlan(){
  agentChat?.cancelProposals()
  invalidatePlan();const task=createAgentTask()
  const envelope=sdk.createCommandEnvelope(AGENT_REVISION_COMMAND,task.arguments,{origin:'ai',mode:'plan',expectedRevision:doc().revision})
  const planned=await sdk.executeCommandEnvelope(envelope)
  pendingPlan={task,envelope,record:planned.result,documentId:doc().id,fingerprint:doc().fingerprint()}
  displayAgentPlan(pendingPlan)
  focusRegion([187,16,247,73])
  message(i18n.locale==='zh'?'计划已绑定当前图纸与精确参数 · 画布显示移动 / 删除 / 新增差异 · 尚未修改':'Plan bound to exact arguments and drawing state · canvas shows move / delete / add diff · no mutation')
}
function timeline(text){const item=document.createElement('li');item.textContent=text;$('receipt-timeline').append(item)}
async function commitAgentPlan(){
  const plan=pendingPlan;if(!plan)throw new Error(i18n.locale==='zh'?'请先生成精确计划。':'Build an exact plan first.')
  if(doc().id!==plan.documentId||doc().revision!==plan.envelope.expectedRevision||doc().fingerprint()!==plan.fingerprint){invalidatePlan();throw new Error(i18n.locale==='zh'?'图纸已改变，请重新生成计划。':'Drawing changed. Build a fresh plan.')}
  $('confirm').disabled=true
  const started=performance.now(),envelope=sdk.createCommandEnvelope(plan.envelope.command,plan.envelope.arguments,{origin:'ai',expectedRevision:plan.envelope.expectedRevision,confirmation:{status:'confirmed',planId:plan.envelope.id,confirmedBy:'playground-user'}})
  const receipt=await sdk.executeCommandEnvelope(envelope),elapsed=performance.now()-started
  pendingPlan=null;lastReceipt={receipt,planId:plan.envelope.id,binding:plan.record.binding}
  $('diff-legend').hidden=true;$('plan-details').hidden=true;$('plan-steps').replaceChildren();$('canvas-diff').hidden=true
  $('plan-state').dataset.state='committed';$('plan-state').textContent=i18n.locale==='zh'?`已原子提交到修订 ${receipt.afterRevision} · 可一键撤销或验证 KJP 重开`:`Atomically committed at revision ${receipt.afterRevision} · undo or verify a KJP reopen below`
  $('receipt-panel').hidden=false;$('receipt-timeline').replaceChildren()
  timeline(i18n.locale==='zh'?`意图已确定化 · 预设 ${plan.task.preset}`:`Intent normalized · preset ${plan.task.preset}`)
  timeline(`SHA-256 ${plan.record.binding.slice(0,16)}… · REV ${receipt.beforeRevision}`)
  timeline(i18n.locale==='zh'?'人工批准 · playground-user':'Human approval · playground-user')
  timeline(i18n.locale==='zh'?`原子事务已提交 · REV ${receipt.beforeRevision} → ${receipt.afterRevision} · ${elapsed.toFixed(0)} ms`:`Atomic transaction committed · REV ${receipt.beforeRevision} → ${receipt.afterRevision} · ${elapsed.toFixed(0)} ms`)
  $('receipt-undo').disabled=false;$('file-state').textContent=i18n.locale==='zh'?'内存中已修改':'Modified in memory';workbench.dataset.demoState='committed';refresh();message(i18n.locale==='zh'?`Agent 来源命令已提交 · 回执 ${receipt.commandEnvelopeId}`:`AI-origin command committed · receipt ${receipt.commandEnvelopeId}`)
}
$('agent-preset').onchange=()=>{invalidatePlan();setCanonicalIntent();render()}
$('agent-intent').oninput=()=>{if(pendingPlan){invalidatePlan();render()}}
$('agent-intent').onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();run(previewAgentPlan)}}
$('plan').onclick=()=>run(previewAgentPlan)
$('clear-plan').onclick=()=>{invalidatePlan();render();message(i18n.locale==='zh'?'计划已清除 · 图纸未改变':'Plan cleared · drawing unchanged')}
$('confirm').onclick=()=>run(commitAgentPlan)
$('receipt-undo').onclick=()=>run(async()=>{await execute('UNDO',{}, {preserveReceipt:true});$('receipt-undo').disabled=true;$('plan-state').dataset.state='verified';$('plan-state').textContent=i18n.locale==='zh'?'撤销已验证 · 原始几何已恢复，可用 Redo 重做':'Undo verified · original geometry restored; Redo remains available';timeline(i18n.locale==='zh'?`撤销完成 · 当前 REV ${doc().revision}`:`Undo complete · current REV ${doc().revision}`);workbench.dataset.demoState='undone'})
$('receipt-save').onclick=()=>run(async()=>{const bytes=await saveProject();timeline(i18n.locale==='zh'?`KJP 下载已请求 · ${formatBytes(bytes.length)}`:`KJP download requested · ${formatBytes(bytes.length)}`)})
$('receipt-reopen').onclick=()=>run(async()=>{const bytes=await packageProject(),fingerprint=doc().fingerprint(),next=createKJDrawSDK({documentAuthority:authority,solidAuthority});registerShowcaseCommand(next);const reopened=await KJProjectSession.open(bytes,{sdk:next}),match=reopened.activeDocument.fingerprint()===fingerprint,count=reopened.activeDocument.listEntities().length;reopened.destroy();if(!match)throw new Error('KJP reopen fingerprint mismatch.');$('plan-state').dataset.state='verified';$('plan-state').textContent=i18n.locale==='zh'?`KJP 重开验证通过 · ${count.toLocaleString()} 个对象 · 指纹一致`:`KJP reopen verified · ${count.toLocaleString()} entities · fingerprint match`;timeline(i18n.locale==='zh'?`保存 / 重开验证通过 · ${formatBytes(bytes.length)} · 指纹一致`:`Save / reopen verified · ${formatBytes(bytes.length)} · fingerprint match`);workbench.dataset.demoState='verified';message(i18n.locale==='zh'?'KJP 往返验证通过 · 当前工作区未被替换':'KJP round-trip verified · current workspace was not replaced')})
function pointer(e){const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
function snap(p,excludeIds=[],referencePoint=null){
  snapHit=null;delete workbench.dataset.snapMode
  if(!snapEnabled||!sdk)return p
  let settings
  try{settings=getDocumentSnapSettings(doc())}catch{return p}
  if(!settings.modes.length)return p
  const options={radius:settings.aperture/camera.scale,modes:settings.modes,spaceId:activeSpaceId(),...(referencePoint?{referencePoint}:{})}
  // The core filters the active drawing space and hidden/frozen entities. Avoid
  // materializing every visible id on the common pointer-move path.
  if(excludeIds.length)options.excludeEntityIds=excludeIds
  const hit=sdk.snap(sceneCursor(p,canvasRenderer),options)[0]
  if(hit){snapHit=hit;workbench.dataset.snapMode=hit.mode}
  return hit?.point??p
}
function constrainTracking(value,base){if(!base||snapHit)return value;if(orthoEnabled)return constrainOrthogonalDraftPoint(value,base);if(polarEnabled)return constrainPolarDraftPoint(value,base,polarAngle);return value}
function constrainedPoint(p){return constrainTracking(snap(p,[],start),start)}
function translationPoint(p,base,excludeIds=[]){return constrainTracking(snap(p,excludeIds,base),base)}
function unrelatedPointer(event){
  const owner=pan??selectionBox??gripDrag??dragMove
  return (event.pointerType==='touch'&&!event.isPrimary)||(owner&&owner.pointerId!==event.pointerId)
}
canvas.onpointermove=e=>{
  if(unrelatedPointer(e))return
  const hadSnap=Boolean(snapHit)
  const p=pointer(e)
  const binding=selectionBox??gripDrag??dragMove??fence
  if(binding&&!pointerBindingValid(binding)){cancelSelectionGestures();message(t('interactionChanged'));render();return}
  if(pan){canvasRenderer.panBy(p[0]-pan.p[0],p[1]-pan.p[1],{render:false});pan.p=p;scheduleViewportRender();return}
  if(selectionBox){selectionBox.current=p;cursor=world(p);$('hint').textContent=t(p[0]<selectionBox.start[0]?'crossingHint':'windowHint');render();return}
  if(gripDrag){
    const target=translationPoint(world(p),gripDrag.grip.point,[gripDrag.grip.entityId]);cursor=[target[0],target[1],gripDrag.grip.point[2]];gripDrag.target=cursor;gripDrag.started=Math.hypot(p[0]-gripDrag.start[0],p[1]-gripDrag.start[1])>=3
    try{gripDrag.preview={type:gripDrag.entity.type,payload:editEntityGrip(gripDrag.entity,gripDrag.grip.id,cursor)};gripDrag.error=null}catch(error){gripDrag.preview=null;gripDrag.error=error;message(error.message)}
    $('coordinates').textContent=`X ${cursor[0].toFixed(2)} · Y ${cursor[1].toFixed(2)}`;render();return
  }
  if(boundaryEdit){
    cursor=world(p);$('coordinates').textContent=`X ${cursor[0].toFixed(2)} · Y ${cursor[1].toFixed(2)}`;boundaryEdit.preview=null
    if(boundaryEdit.session.state.phase==='targets'&&!busy){const hit=canvasRenderer.hitTest(p,9,{includeLocked:true});if(hit)try{boundaryEdit.preview=boundaryEdit.session.preview(hit.entity.id,cursor)}catch{}}
    render();return
  }
  if(dragMove&&Math.hypot(p[0]-dragMove.screenStart[0],p[1]-dragMove.screenStart[1])>4)dragMove.started=true
  const transformBase=translation?.base??dragMove?.worldStart
  cursor=['PEDIT','BREAK'].includes(modification?.definition.command)?world(p):transformBase?translationPoint(world(p),transformBase):constrainedPoint(world(p));$('coordinates').textContent=`X ${cursor[0].toFixed(2)} · Y ${cursor[1].toFixed(2)}`
  const grip=tool==='select'&&selectedIds().length===1&&!dragMove?canvasRenderer.hitGrip(p):null,nextHover=grip?`${grip.entityId}:${grip.id}`:null
  if(nextHover!==hoveredGrip){hoveredGrip=nextHover;canvas.style.cursor=grip?'crosshair':tool==='pan'?'grab':tool==='select'?'default':'crosshair';render()}
  if(start||drafting||modification||translation?.base||dragMove?.started||fence||snapHit||hadSnap){
    if(!paintPointer()&&!viewportRenderFrame)render()
  }
}
canvas.onpointerdown=e=>{
  if(unrelatedPointer(e)||pan||selectionBox||gripDrag||dragMove)return
  if(e.button===1||(e.button===0&&tool==='pan')){e.preventDefault();cancelSelectionGestures();pan={p:pointer(e),pointerId:e.pointerId};canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';return}
  if(e.button!==0)return
  if(busy){busyNotice();return}
  canvas.focus({preventScroll:true})
  const raw=world(pointer(e)),p=['PEDIT','BREAK'].includes(modification?.definition.command)?raw:translation?.base?translationPoint(raw,translation.base):constrainedPoint(raw)
  if(boundaryEdit){
    const location=pointer(e),state=boundaryEdit.session.state
    if(state.phase==='boundaries'){
      const id=canvasRenderer.hitTest(location,9,{includeLocked:true})?.entity.id
      const operation=e.ctrlKey||e.metaKey?'remove':e.shiftKey?'add':id&&state.boundaryIds.includes(id)?'remove':'add'
      if(id)run(()=>setBoundarySelection([id],operation))
      else {selectionBox={...pointerBinding(),boundary:boundaryEdit,pointerId:e.pointerId,start:location,current:location,operation,initialIds:[...state.boundaryIds]};canvas.setPointerCapture(e.pointerId);e.preventDefault();render()}
    }else if(state.phase==='targets')run(()=>applyBoundaryTarget(location))
    return
  }
  if(fence){if(!pointerBindingValid(fence)){setTool('select');message(t('interactionChanged'));return}if(!fence.points.length)fence.operation=selectionOperation(e);fence.points.push(pointer(e));cursor=world(pointer(e));render();return}
  if(translation){
    if(!translationValid(translation)){setTool('select');message(t('drawingChanged'));return}
    if(!translation.ids.length){const hit=canvasRenderer.hitTest(pointer(e),9);if(!hit){message(t('moveChoose'));return}replaceSelection([hit.entity.id]);translation.ids=selectedIds();refresh();updateTranslationHint();return}
    if(!translation.base){translation.base=p;cursor=p;updateTranslationHint();render();return}
    const task=translation;translation=null;run(()=>commitTranslation(task,p));return
  }
  if(modification){run(()=>addModificationPoint(p));return}
  if(drafting){run(()=>applyDraftInput(p));return}
  if(tool==='select'){
    const location=pointer(e),operation=selectionOperation(e),initialIds=selectedIds()
    const grip=operation==='replace'&&initialIds.length===1?canvasRenderer.hitGrip(location):null
    if(grip){gripDrag={...pointerBinding(),pointerId:e.pointerId,start:location,grip,entity:doc().getObject(grip.entityId),target:null,preview:null,error:null,started:false};workbench.dataset.grip=`${grip.entityId}:${grip.id}`;canvas.setPointerCapture(e.pointerId);$('hint').textContent=t('gripHint');e.preventDefault();return}
    const id=canvasRenderer.hitTest(pointer(e),9)?.entity.id??null
    if(!id){selectionBox={...pointerBinding(),pointerId:e.pointerId,start:location,current:location,operation,initialIds};canvas.setPointerCapture(e.pointerId);e.preventDefault();render();return}
    if(operation!=='replace')applySelection([id],operation,initialIds);else if(!selection.has(id))replaceSelection([id])
    if(operation==='replace'){dragMove={...pointerBinding(),screenStart:location,worldStart:world(location),ids:selectedIds(),pointerId:e.pointerId,started:false};canvas.setPointerCapture(e.pointerId)}
    selectSidePanel('properties');refresh();return
  }
  if(tool==='text'){run(async()=>{const zh=i18n.locale==='zh',styles=doc().getTable('textStyles'),values=await requestLocalCommand({title:zh?'放置文字':'Place text',fields:[{name:'type',label:zh?'文字类型':'Text type',value:'TEXT',options:[['TEXT',zh?'单行文字':'Single-line text'],['MTEXT',zh?'多行文字':'Multiline text']]},{name:'text',label:zh?'文字内容':'Text content',type:'textarea',value:'KJDraw 文字'},{name:'styleId',label:zh?'文字样式':'Text style',value:styles.currentId??styles.records[0]?.id??'',options:styles.records.map(record=>[record.id,record.name])},{name:'height',label:zh?'高度':'Height',type:'number',value:2.5,min:Number.EPSILON,max:1e12,step:'any'},{name:'rotationDegrees',label:zh?'旋转（度）':'Rotation (degrees)',type:'number',value:0,step:'any'},{name:'attachment',label:zh?'对齐':'Alignment',value:'7',options:[['1',zh?'左上':'Top left'],['2',zh?'中上':'Top center'],['3',zh?'右上':'Top right'],['4',zh?'左中':'Middle left'],['5',zh?'居中':'Middle center'],['6',zh?'右中':'Middle right'],['7',zh?'左下':'Bottom left'],['8',zh?'中下':'Bottom center'],['9',zh?'右下':'Bottom right']]}]});if(!values?.text)return;const attachment=Number(values.attachment),payload={position:p,text:values.text,height:Number(values.height),rotation:Number(values.rotationDegrees)*Math.PI/180,styleId:values.styleId};if(values.type==='MTEXT')payload.attachmentPoint=attachment;else{payload.horizontalAlignment=(attachment-1)%3;payload.verticalAlignment=attachment<=3?3:attachment<=6?2:0;if(payload.horizontalAlignment||payload.verticalAlignment)payload.alignmentPoint=p}await execute('CREATE',{type:values.type,payload})});return}
  if(tool==='measure'){
    const mode=$('measure-mode').value
    if(mode==='coordinate'){presentMeasurement('COORDINATE',{point:p});return}
    if(mode==='angle'){
      if(!draft.length){draft=[p];start=p;cursor=p;message(i18n.locale==='zh'?'指定第一射线上的点':'Choose a point on the first ray');return}
      if(draft.length===1){draft.push(p);message(i18n.locale==='zh'?'指定第二射线上的点':'Choose a point on the second ray');render();return}
      const [vertex,firstPoint]=draft;draft=[];start=null;run(()=>query('ANGLE',{vertex,firstPoint,secondPoint:p}));return
    }
    if(!start){start=p;cursor=p;message(i18n.locale==='zh'?'指定第二个距离点':'Choose the second distance point');return}
    const first=start;start=null;run(()=>query('DISTANCE',{firstPoint:first,secondPoint:p}));return
  }
}
canvas.onpointerup=e=>{
  if(unrelatedPointer(e))return
  const box=selectionBox?.pointerId===e.pointerId?selectionBox:null,grip=gripDrag?.pointerId===e.pointerId?gripDrag:null,drag=dragMove?.pointerId===e.pointerId?dragMove:null,binding=box??grip??drag
  const valid=!binding||pointerBindingValid(binding),location=pointer(e)
  if(binding)cancelSelectionGestures()
  const endedPan=pan?.pointerId===e.pointerId
  if(endedPan)pan=null
  if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)
  canvas.style.cursor=tool==='pan'?'grab':tool==='select'?'default':'crosshair'
  if(!valid){message(t('interactionChanged'));render();return}
  if(endedPan)return
  if(box){const moved=Math.hypot(location[0]-box.start[0],location[1]-box.start[1])>=3;if(box.boundary){if(boundaryEdit===box.boundary)run(()=>setBoundarySelection(moved?canvasRenderer.selectBox(box.start,location,{includeLocked:true}):[],box.operation,box.initialIds));return}applySelection(moved?canvasRenderer.selectBox(box.start,location):[],box.operation,box.initialIds);$('hint').textContent=t('canvasHint');return}
  if(grip){
    if(grip.started){const point=translationPoint(world(location),grip.grip.point,[grip.grip.entityId]),target=[point[0],point[1],grip.grip.point[2]];run(async()=>{editEntityGrip(grip.entity,grip.grip.id,target);await execute('GRIPEDIT',{id:grip.grip.entityId,gripId:grip.grip.id,point:target},{expectedRevision:grip.revision});message(t('gripApplied'))})}
    $('hint').textContent=t('canvasHint');render();return
  }
  if(drag?.started)run(()=>commitTranslation({...drag,command:'MOVE',base:drag.worldStart},translationPoint(world(location),drag.worldStart)))
  else render()
}
canvas.ondblclick=e=>{
  if(e.button!==0||!drafting)return
  const points=drafting.session.points,previous=points.at(-2),last=points.at(-1)
  if(previous&&last&&Math.hypot(last[0]-previous[0],last[1]-previous[1])<=1e-9)undoDraftPoint()
  if(drafting.session.state.canFinish){e.preventDefault();run(()=>applyDraftInput(null,{finish:true}))}
}
canvas.onpointercancel=e=>{if(!unrelatedPointer(e))setTool('select')}
canvas.onpointerleave=e=>{if(!unrelatedPointer(e)&&boundaryEdit?.preview){boundaryEdit.preview=null;render()}}
canvas.onlostpointercapture=e=>{if(pan?.pointerId===e.pointerId)pan=null;if([dragMove,selectionBox,gripDrag].some(binding=>binding?.pointerId===e.pointerId)){cancelSelectionGestures();render()}}
canvas.addEventListener('wheel',e=>{
  e.preventDefault();cancelSelectionGestures()
  canvasRenderer.zoomAt(Math.exp(-e.deltaY*.001),pointer(e),{render:false})
  scheduleViewportRender()
},{passive:false})
window.addEventListener('keydown',e=>{
  if(e.target instanceof Element&&e.target.closest('.kjwb'))return
  if(document.querySelector('dialog[open]'))return
  if(e.key==='Escape'&&dxfRead){e.preventDefault();dxfRead.abort();return}
  if(e.key==='Escape'){e.preventDefault();setTool('select');invalidatePlan();render();return}
  if(e.key==='F8'){e.preventDefault();$('ortho').click();return}
  if(e.key==='F10'){e.preventDefault();$('polar').click();return}
  if(['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)||e.target.isContentEditable)return
  const key=e.key.toLowerCase()
  if(e.ctrlKey||e.metaKey){
    if(key==='a'){e.preventDefault();if(busy)return busyNotice();setTool('select');applySelection(canvasRenderer.selectAll(),'replace')}
    if(key==='z'){e.preventDefault();setTool('select');run(()=>execute(e.shiftKey?'REDO':'UNDO'))}
    if(key==='s'){e.preventDefault();run(saveProject)}
    if(key==='o'){e.preventDefault();chooseFile()}
    return
  }
  if(e.altKey)return
  if(boundaryEdit){
    if(e.key==='Enter'){e.preventDefault();if(boundaryEdit.session.state.phase==='boundaries')run(confirmBoundaryEdit);else finishBoundaryEdit();return}
    if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();updateBoundaryEditHint();return}
  }
  if(fence){if(e.key==='Enter'){e.preventDefault();finishFence();return}if(e.key==='Backspace'){e.preventDefault();fence.points.pop();render();return}}
  if(drafting){
    if(e.key==='Enter'&&drafting.session.state.canFinish){e.preventDefault();run(()=>applyDraftInput(null,{finish:true}));return}
    if(key==='c'&&drafting.session.state.canClose){e.preventDefault();run(()=>applyDraftInput(null,{close:true}));return}
    if(e.key==='Backspace'){e.preventDefault();undoDraftPoint();return}
  }
  if(e.key==='Delete'){e.preventDefault();run(()=>{requireSelection();return execute('ERASE',{ids:selectedIds()})});return}
  const configured=e.key.length===1?resolveHotkey(e.key,hotkeySettings):null
  if(configured){e.preventDefault();invokeConfiguredCommand(configured);return}
  const tools={e:'ellipse',x:'xline',q:'point',t:'text',d:'measure',v:'select'}
  if(tools[key]){e.preventDefault();setTool(tools[key])}
})
let sizeFrame=0
function scheduleResize(){
  if(!sizeFrame)sizeFrame=requestAnimationFrame(()=>{sizeFrame=0;resize(true)})
}
window.addEventListener('resize',scheduleResize)
i18n.apply()
new ResizeObserver(scheduleResize).observe($('drop-zone'))
const narrowLayout=window.matchMedia('(max-width: 780px)')
if(narrowLayout.matches)setPanelOpen('inspector',false)
narrowLayout.addEventListener('change',event=>{if(boundaryEdit)setTool('select');if(event.matches){setPanelOpen('layers',false);setPanelOpen('inspector',false);requestAnimationFrame(resize)}})
try {
  const {instance}=await instantiateKJCoreWasm(new URL('../../web/public/kjcore/kjcore.wasm',import.meta.url))
  registerGeometryBackend(createWasmGeometryBackend(instance));authority=createKJCoreDocumentAuthority(instance);solidAuthority=createKJCoreSolidBackend(instance)
} catch(e){message('WASM unavailable · JavaScript reference mode');console.warn(e.message)}
await freshSample();resize();fit()
agentChat=createAgentChat($('ai-chat-content'),{locale:()=>i18n.locale,connectionStorage:AI_SURFACE?sessionStorage:localStorage,getContext:()=>({sdk,document:doc(),project:session}),getSelected:()=>selectedIds(),captureView:()=>{const a=world([0,0]),b=world([width,height]);return captureDrawingView(doc(),{bounds:[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])],width:Math.min(1200,Math.max(1,Math.round(width))),height:Math.min(900,Math.max(1,Math.round(height))),theme:'light'})},onBeforeRun:()=>{invalidatePlan();render()},onPreview:previewAgentDrawing,renderProposalPreview:renderAgentProposalPreview,onOpenEditor:setAiEditorOpen,onProposalApplied:value=>persistApprovedRoadRecipe(value,()=>({sdk,document:doc(),project:session})),prepareRoadContext:(context,tools)=>prepareRoadDrawingContext(context,()=>({sdk,document:doc(),project:session}),tools),runMutation:async operation=>{let result;await run(async()=>{result=await operation()});return result},onApplied:()=>{invalidatePlan();$('file-state').textContent=i18n.locale==='zh'?'内存中已修改':'Modified in memory';refresh();render()},onSave:saveAgentDocument,onVerifyReopen:verifyAgentReopen})
initializeAgentWindow()

function filterLayers(){
  const term=$('layer-search').value.trim().toLocaleLowerCase()
  let matches=0
  for(const row of $('layers').children){row.hidden=!row.dataset.layerName.toLocaleLowerCase().includes(term);if(!row.hidden)matches++}
  $('layer-search-empty').hidden=matches>0
}

function initializeWorkbenchChrome(){
  const sample=document.querySelector('.sample-ribbon');sample.classList.remove('ribbon-group')
  document.querySelector('.site-header').insertBefore(sample,document.querySelector('.top-document'))
  const layoutSelect=document.createElement('select');layoutSelect.id='layout-select';layoutSelect.dataset.i18nLabel='layout';layoutSelect.setAttribute('aria-label',t('layout'))
  for(const layout of KJDRAW_LAYOUTS){const option=document.createElement('option');option.value=layout;option.dataset.i18n=`layout_${layout}`;option.textContent=t(option.dataset.i18n);layoutSelect.append(option)}
  let savedLayout='classic';try{savedLayout=normalizeWorkbenchLayout(localStorage.getItem('kjdraw.layout'))}catch{};if(INITIAL_QUERY.get('layout')==='focus')savedLayout='focus'
  layoutSelect.value=savedLayout;workbench.dataset.layout=savedLayout
  layoutSelect.onchange=()=>{if(boundaryEdit)setTool('select');const layout=normalizeWorkbenchLayout(layoutSelect.value);workbench.dataset.layout=layout;try{localStorage.setItem('kjdraw.layout',layout)}catch{}requestAnimationFrame(()=>{resize();canvas.focus()})}
  document.querySelector('.site-header').insertBefore(layoutSelect,document.querySelector('.top-document'))
  $('move-selection').dataset.tool='move';$('copy-selection').dataset.tool='copy'
  document.querySelector('.ribbon-tabs > span').textContent='2D'
  const groups=[...document.querySelectorAll('.ribbon-group')]
  const groupSections={file:'file',output:'file',view:'view',draw:'draw',construct:'draw',modify:'modify',inspect:'inspect'}
  for(const group of groups){const key=group.querySelector(':scope > small')?.dataset.i18n;group.dataset.section=groupSections[key]??'file';if(['construct','modify','inspect'].includes(key))group.classList.add('compact')}
  initializeDraftingControls()
  const ribbonGroups=[...document.querySelectorAll('.ribbon-group')]
  const showSection=section=>{for(const group of ribbonGroups)group.hidden=section==='home'?group.matches('.drawing-library,.annotation-library,.fill-library,.modification-library'):group.dataset.section!==section&&group.dataset.section!=='view';document.querySelector('.ribbon-groups').scrollLeft=0}
  showSection('home')
  for(const tab of document.querySelectorAll('.ribbon-tabs button')){
    tab.setAttribute('aria-pressed',String(tab.classList.contains('active')))
    tab.onclick=()=>{for(const sibling of tab.parentElement.querySelectorAll('button')){sibling.classList.toggle('active',sibling===tab);sibling.setAttribute('aria-pressed',String(sibling===tab))}showSection(tab.dataset.i18n)}
  }
  const icons={'toggle-layers':'layers','toggle-inspector':'panel',undo:'undo',redo:'redo','move-selection':'move','copy-selection':'copy','rotate-selection':'rotate','offset-selection':'offset','delete-selection':'delete','measure-entity':'area','fit-ribbon':'fit'}
  const shortcuts={select:'V',line:'L',polyline:'P',circle:'C',arc:'A',text:'T',rectangle:'R',ellipse:'E',point:'Q',xline:'X',measure:'D',move:'M'}
  for(const button of document.querySelectorAll('.ribbon-group > button')){
    const label=document.createElement('span');label.textContent=button.textContent
    if(button.dataset.i18n){label.dataset.i18n=button.dataset.i18n;delete button.dataset.i18n}
    button.replaceChildren();button.insertAdjacentHTML('afterbegin',kjdrawIcon(button.dataset.icon||button.dataset.tool||icons[button.id]))
    button.append(label)
    if(shortcuts[button.dataset.tool]){button.dataset.shortcut=shortcuts[button.dataset.tool];button.setAttribute('aria-keyshortcuts',shortcuts[button.dataset.tool])}
  }
  const updateTooltips=()=>{for(const button of document.querySelectorAll('.ribbon-group > button'))button.title=`${button.textContent.trim()}${button.dataset.shortcut?` (${button.dataset.shortcut})`:''}`}
  document.addEventListener('kjdraw:language',updateTooltips);updateTooltips()
  const navigator=document.createElement('div');navigator.className='canvas-navigator';navigator.setAttribute('role','toolbar');navigator.dataset.i18nLabel='navigation';navigator.setAttribute('aria-label',t('navigation'))
  for(const [name,icon,key] of [['select','select','select'],['fence','polyline','fence'],['pan','pan','pan'],['fit','fit','fit'],['zoom-in','zoom-in','zoomIn'],['zoom-out','zoom-out','zoomOut']]){
    const button=document.createElement('button');button.id=`nav-${name}`;button.innerHTML=kjdrawIcon(icon);button.dataset.i18nTitle=key;button.dataset.i18nLabel=key;button.title=t(key);button.setAttribute('aria-label',t(key))
    if(['select','pan','fence'].includes(name)){button.dataset.tool=name;button.onclick=()=>setTool(name)}
    else button.onclick=()=>{if(name==='fit')fit();else {canvasRenderer.zoomAt(name==='zoom-in'?1.25:.8);render({scenePainted:true})}canvas.focus()}
    navigator.append(button)
  }
  $('drop-zone').append(navigator)
  for(const [id,icon] of Object.entries({'close-layers':'close','close-inspector':'close','show-all-layers':'eye','new-layer':'plus','new-drawing':'plus'}))$(id).innerHTML=kjdrawIcon(icon)
  const search=document.createElement('label');search.className='layer-search';search.innerHTML=kjdrawIcon('search')
  const input=document.createElement('input');input.id='layer-search';input.type='search';input.dataset.i18nPlaceholder='searchLayers';input.setAttribute('aria-label',t('searchLayers'));input.oninput=filterLayers;search.append(input)
  $('layers').before(search)
  const empty=document.createElement('p');empty.id='layer-search-empty';empty.className='layer-empty';empty.dataset.i18n='noLayersFound';empty.hidden=true;$('layers').after(empty)
  const openSample=document.createElement('button');openSample.id='open-agent-sample';openSample.dataset.i18n='openAgentSample';openSample.textContent=t('openAgentSample');$('agent-title').after(openSample)
  for(const [name,selector,variable] of [['layers','.left-panel','--left-width'],['inspector','.right-panel','--right-width']]){
    const panel=document.querySelector(selector),handle=document.createElement('div');handle.className='panel-resizer';handle.tabIndex=0;handle.role='separator';handle.setAttribute('aria-orientation','vertical');handle.setAttribute('aria-label',t(name==='layers'?'resizeLayers':'resizeProperties'));handle.setAttribute('aria-valuemin','220');handle.setAttribute('aria-valuemax','420')
    const adjust=value=>{const next=Math.max(220,Math.min(420,window.innerWidth*.35,value));workbench.style.setProperty(variable,`${next}px`);handle.setAttribute('aria-valuenow',String(Math.round(next)));resize()}
    handle.setAttribute('aria-valuenow',String(Math.round(panel.getBoundingClientRect().width||300)))
    handle.onpointerdown=event=>{if(event.button!==0)return;event.preventDefault();const x=event.clientX,start=panel.getBoundingClientRect().width;handle.setPointerCapture(event.pointerId);handle.onpointermove=move=>adjust(start+(move.clientX-x)*(name==='layers'?1:-1));handle.onpointerup=()=>{handle.onpointermove=null};handle.onlostpointercapture=()=>{handle.onpointermove=null}}
    handle.onkeydown=event=>{if(!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();adjust(panel.getBoundingClientRect().width+(event.key==='ArrowRight'?20:-20)*(name==='layers'?1:-1))}
    panel.append(handle)
  }
}

function initializeDraftingControls(){
  const bilingual=(element,en,zh)=>{element.dataset.labelEn=en;element.dataset.labelZh=zh;element.textContent=i18n.locale==='zh'?zh:en;return element}
  const library=document.createElement('div');library.className='ribbon-group drawing-library';library.dataset.section='draw'
  library.append(bilingual(document.createElement('small'),'CONSTRUCTION','图形构造'))
  const picker=document.createElement('select');picker.id='drawing-tool'
  for(const [value,en,zh] of [['line','Line','直线'],['polyline','Polyline','多段线'],['circle','Circle','圆'],['arc','Arc','圆弧'],['ellipse','Ellipse','椭圆'],['rectangle','Rectangle','矩形'],['polygon','Polygon','正多边形'],['spline','Spline','样条曲线'],['hatch','Hatch / fill','填充'],['dimension','Dimension','尺寸标注'],['leader','Leader','引线'],['point','Point','点'],['ray','Ray','射线'],['xline','Construction line','构造线']]){
    const option=bilingual(document.createElement('option'),en,zh);option.value=value;picker.append(option)
  }
  picker.setAttribute('aria-label',i18n.locale==='zh'?'绘图工具':'Drawing tool');picker.onchange=()=>{if(!busy){setTool(picker.value);canvas.focus()}}
  library.append(picker)
  const blocks=bilingual(document.createElement('button'),'Create block','创建块');blocks.id='block-create';blocks.type='button';blocks.onclick=()=>run(openBlockCreator);library.append(blocks)
  const insert=bilingual(document.createElement('button'),'Insert block','插入已有块');insert.id='block-insert';insert.type='button';insert.disabled=true;insert.onclick=()=>run(openBlockInserter);library.append(insert)
  const components=bilingual(document.createElement('button'),'Components','部件库');components.id='component-library';components.type='button';components.onclick=()=>run(openComponentLibrary);library.append(components)
  document.querySelector('.ribbon-groups').insertBefore(library,document.querySelector('.ribbon-group[data-section="modify"]'))
  const annotation=document.createElement('div');annotation.className='ribbon-group annotation-library';annotation.dataset.section='draw';annotation.append(bilingual(document.createElement('small'),'ANNOTATION','注释') )
  const annotationPicker=document.createElement('select');annotationPicker.id='annotation-tool'
  for(const [value,en,zh] of [['','Choose annotation…','选择注释…'],['text','Text','文字'],['aligned','Aligned dimension','对齐标注'],['linear','Linear dimension','线性标注'],['angular','Angular dimension','角度标注'],['radius','Radius dimension','半径标注'],['diameter','Diameter dimension','直径标注'],['leader','Leader','引线']]){const option=bilingual(document.createElement('option'),en,zh);option.value=value;if(!value)option.disabled=true;annotationPicker.append(option)}
  annotationPicker.setAttribute('aria-label',i18n.locale==='zh'?'注释工具':'Annotation tool')
  annotationPicker.onchange=()=>{
    if(busy){busyNotice();syncAnnotationFillControls();return}
    const value=annotationPicker.value
    if(value==='text'||value==='leader')setTool(value)
    else {const type=({aligned:'ALIGNED',linear:'ROTATED',angular:'ANGULAR_3_POINT',radius:'RADIUS',diameter:'DIAMETER'})[value];if(type){$('dimension-type').value=type;setTool('dimension')}}
    canvas.focus()
  }
  annotation.append(annotationPicker);library.after(annotation)
  const fillLibrary=document.createElement('div');fillLibrary.className='ribbon-group fill-library';fillLibrary.dataset.section='draw';fillLibrary.append(bilingual(document.createElement('small'),'FILL','填充'))
  const fillPicker=document.createElement('select');fillPicker.id='fill-tool'
  for(const [value,en,zh] of [['','Choose fill…','选择填充…'],['ANSI31','ANSI31 · Diagonal','ANSI31 · 斜线'],['ANSI37','ANSI37 · Cross','ANSI37 · 交叉'],['SOLID','SOLID · Solid fill','SOLID · 实心'],['edit','Edit selected hatch…','编辑选中填充…']]){const option=bilingual(document.createElement('option'),en,zh);option.value=value;if(!value||value==='edit')option.disabled=true;fillPicker.append(option)}
  fillPicker.setAttribute('aria-label',i18n.locale==='zh'?'填充工具':'Fill tool')
  fillPicker.onchange=()=>{
    if(busy){busyNotice();syncAnnotationFillControls();return}
    const value=fillPicker.value
    if(value==='edit'){const selected=selectedHatchContext();fillPicker.value='';if(selected)run(()=>editSelectedHatch(selected.hatch,selected.sourceIds));return}
    $('hatch-pattern').value=value;setTool('hatch');canvas.focus()
  }
  annotation.after(fillLibrary);fillLibrary.append(fillPicker)
  const options=document.createElement('div');options.id='draft-options';options.className='draft-options';options.hidden=true;options.setAttribute('role','toolbar');options.setAttribute('aria-label','Drawing options')
  const add=(id,en,zh,tools,values,defaultValue,limits={})=>{
    const label=document.createElement('label');label.dataset.draftTools=tools;label.append(bilingual(document.createElement('span'),en,zh));let input
    if(values){input=document.createElement('select');for(const [value,labelEn,labelZh] of values){const option=bilingual(document.createElement('option'),labelEn,labelZh);option.value=value;input.append(option)}}
    else {input=document.createElement(limits.type==='textarea'?'textarea':'input');if(input.tagName==='INPUT')input.type=limits.type??'number';for(const [key,value]of Object.entries(limits))if(key!=='type')input[key]=String(value)}
    input.id=id;if(input.type==='checkbox')input.checked=Boolean(defaultValue);else input.value=String(defaultValue);input.dataset.previousValue=input.type==='checkbox'?String(input.checked):input.value;input.setAttribute('aria-label',i18n.locale==='zh'?zh:en)
    input.onchange=()=>{
      if(busy||drafting?.session.points.length){if(input.type==='checkbox')input.checked=input.dataset.previousValue==='true';else input.value=input.dataset.previousValue;if(busy)busyNotice();else message(i18n.locale==='zh'?'请先完成或按 Esc 取消当前图形，再更改构造参数。':'Finish the current shape or press Esc before changing construction options.');return}
      if(!input.checkValidity()){input.reportValidity();return}
      if(isDraftTool(tool)){setTool(tool);canvas.focus()}
    };label.append(input);options.append(label)
  }
  add('circle-mode','Circle','画圆方式','circle',[['center-radius','Center / radius','圆心 / 半径'],['2-point','Two diameter points','直径两点'],['3-point','Three points','圆上三点'],['tangent-tangent-radius','Tangent / tangent / radius (select 2 lines/circles/arcs)','相切 / 相切 / 半径（先选两条直线/圆/圆弧）']],'center-radius')
  add('circle-radius','TTR radius','相切圆半径','circle',null,10,{min:Number.EPSILON,step:'any'})
  add('arc-mode','Arc','圆弧方式','arc',[['center-start-end','Center / start / end','圆心 / 起点 / 终点'],['3-point','Start / through / end','起点 / 中间点 / 终点']],'center-start-end')
  add('ellipse-mode','Ellipse','椭圆方式','ellipse',[['full','Full ellipse','完整椭圆'],['arc','Elliptical arc (5 points)','椭圆弧（五点）']],'full')
  add('polygon-mode','Construction','构造方式','polygon',[['inscribed','Center / vertex (inscribed)','中心 / 顶点（内接）'],['circumscribed','Center / side midpoint (circumscribed)','中心 / 边中点（外切）'],['edge','Two edge endpoints','边的两个端点']],'inscribed')
  add('polygon-sides','Sides','边数','polygon',null,6,{min:3,max:360,step:1})
  add('spline-degree','Degree','次数','spline',[['2','Quadratic','二次'],['3','Cubic','三次']],'3')
  add('dimension-type','Dimension','标注类型','dimension',[['ALIGNED','Aligned','对齐'],['ROTATED','Linear','线性'],['RADIUS','Radius','半径'],['DIAMETER','Diameter','直径'],['ANGULAR_3_POINT','Three-point angle (including reflex)','三点角度（含反角）']],'ALIGNED')
  add('dimension-direction','Direction','方向','dimension',[['horizontal','Horizontal','水平'],['vertical','Vertical','垂直']],'horizontal')
  add('dimension-style','Style','标注样式','dimension',[['','STANDARD','STANDARD']],'')
  add('dimension-precision','Precision','标注精度','dimension',null,2,{min:0,max:8,step:1})
  add('dimension-scale','Overall scale','标注整体比例','dimension',null,1,{min:.000001,step:'any'})
  add('dimension-height','Text height','字高','dimension',null,2.5,{min:.001,step:'any'})
  add('dimension-text-override','Text override','文字替代','dimension',null,'',{type:'text'})
  add('leader-text','Annotation text','引线文字','leader',null,'Note',{type:'textarea',required:true})
  add('leader-style','Text style','文字样式','leader',[['','STANDARD','STANDARD']],'')
  add('leader-height','Text height','文字高度','leader',null,2.5,{min:.001,step:'any'})
  add('leader-width','Text width (auto)','文字宽度（自动）','leader',null,'',{min:.001,step:'any'})
  add('leader-rotation','Rotation (°)','旋转角度（°）','leader',null,0,{step:'any'})
  add('leader-attachment','Text attachment','文字对齐','leader',[['1','Top left','左上'],['2','Top center','中上'],['3','Top right','右上'],['4','Middle left','左中'],['5','Middle center','居中'],['6','Middle right','右中'],['7','Bottom left','左下'],['8','Bottom center','中下'],['9','Bottom right','右下']],'7')
  add('leader-arrow','Arrowhead','显示箭头','leader',null,true,{type:'checkbox'})
  add('hatch-pattern','Pattern','图案','hatch',[['ANSI31','Diagonal','斜线'],['ANSI37','Cross','交叉'],['SOLID','Solid fill','实心']],'ANSI31')
  add('hatch-scale','Scale','比例','hatch',null,1,{min:.001,step:.1})
  for(const [id,en,zh,tools,action] of [['finish-draft','Finish ↵','完成 ↵','polyline spline hatch leader',()=>run(()=>applyDraftInput(null,{finish:true}))],['close-draft','Close (C)','闭合 (C)','polyline spline hatch',()=>run(()=>applyDraftInput(null,{close:true}))],['undo-draft-point','Undo point','退回一点','polyline spline hatch leader ellipse polygon',undoDraftPoint]]){
    const button=bilingual(document.createElement('button'),en,zh);button.id=id;button.dataset.draftTools=tools;button.onclick=action;options.append(button)
  }
  $('drop-zone').append(options)
  const modify=document.createElement('div');modify.className='ribbon-group modification-library';modify.dataset.section='modify';modify.append(bilingual(document.createElement('small'),'EDIT GEOMETRY','编辑几何'))
  const modifySelect=document.createElement('select');modifySelect.id='modification-tool';const placeholder=bilingual(document.createElement('option'),'More editing tools…','更多修改工具…');placeholder.value='';modifySelect.append(placeholder)
  for(const definition of KJ_MODIFICATION_DEFINITIONS){const option=bilingual(document.createElement('option'),definition.label.en,definition.label.zh);option.value=definition.id;modifySelect.append(option)}
  modifySelect.setAttribute('aria-label',i18n.locale==='zh'?'修改工具':'Modification tool');modifySelect.onchange=()=>{const value=modifySelect.value;modifySelect.value='';if(value)run(()=>beginModification(value))};modify.append(modifySelect);document.querySelector('.ribbon-groups').append(modify)
  document.addEventListener('kjdraw:language',()=>{for(const node of document.querySelectorAll('[data-label-en]'))node.textContent=i18n.locale==='zh'?node.dataset.labelZh:node.dataset.labelEn;for(const label of options.querySelectorAll('label'))label.querySelector('input,select,textarea')?.setAttribute('aria-label',label.querySelector('span').textContent);picker.setAttribute('aria-label',i18n.locale==='zh'?'绘图工具':'Drawing tool');annotationPicker.setAttribute('aria-label',i18n.locale==='zh'?'注释工具':'Annotation tool');fillPicker.setAttribute('aria-label',i18n.locale==='zh'?'填充工具':'Fill tool');modifySelect.setAttribute('aria-label',i18n.locale==='zh'?'修改工具':'Modification tool');options.setAttribute('aria-label',i18n.locale==='zh'?'绘图参数':'Drawing options');if(drafting)updateDraftHint()})
}
