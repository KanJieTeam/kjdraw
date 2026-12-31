import { createKJDrawSDK,createKJDrawEditor, KJDocument } from '../../packages/kjdraw-sdk/src/index.js'
import { streets } from './streets.js'

const zh=new URLSearchParams(location.search).get('lang')==='zh-CN'
const t=(en,cn)=>zh?cn:en
const byId=id=>document.getElementById(id)
document.documentElement.lang=zh?'zh-CN':'en'
if(zh){
 byId('title').textContent='底图换版，保留自己的批注'
 Object.assign(byId('language'),{href:'?lang=en',lang:'en',textContent:'English'})
 byId('compare').textContent='对比两版'
 byId('undo').textContent='撤销'
 byId('redo').textContent='重做'
 byId('export').textContent='导出 DXF'
}
byId('intro').textContent=t('The new base was shifted and rotated 9°. One building outline changed. Compare the plans, check a note and copy it to the new layer.','新版已平移并旋转 9°，其中一处建筑轮廓有变化。对比两版，定位并勾选要迁移的批注，再写入新版。')
byId('source').textContent=t('Lower Manhattan, NYC Open Data. The revision and notes are for demonstration only.','纽约下曼哈顿公开数据。换版操作和批注仅用于演示。')
const sdk=createKJDrawSDK(),previous=KJDocument.create({units:'meter'}),next=sdk.createDocument({units:'meter'})
const angle=Math.PI/20
for(const doc of [previous,next]){
 const current=doc===next
 const pt=(x,y)=>current?[420+x*Math.cos(angle)-y*Math.sin(angle),700+x*Math.sin(angle)+y*Math.cos(angle),0]:[x,y,0]
 await doc.transact('Lower Manhattan',tx=>{
  const layers=new Map()
  for(const [i,[name,...coords]] of streets.entries()){
   if(!layers.has(name))layers.set(name,tx.upsertTableRecord('layers',{type:'LAYER',name,payload:{linetypeId:doc.getTable('linetypes').records.find(r=>r.name.toUpperCase()==='CONTINUOUS').id,color:name==='ROAD'?8:7,visible:true,locked:false,frozen:false,plottable:true}}).id)
   // A controlled edit, not a historical change in the NYC dataset.
   const point=j=>{
    const x=coords[j]/100-1880,y=coords[j+1]/100-1280
    return current&&i===40?pt(x*.76+190*.24,y*.76+110*.24):pt(x,y)
   }
   for(let j=0;j<coords.length-2;j+=2)
     tx.createEntity('LINE',{start:point(j),end:point(j+2),layerId:layers.get(name)},{id:(current?'new':'old')+'-'+i+'-'+j})
  }
  if(!current)for(const [text,x,y] of [[t('Check access','复核出入口'),124,99],[t('Verify corner','核对拐角'),185,111],[t('Site visit','现场复测'),154,155]])
    tx.createEntity('TEXT',{position:pt(x,y),height:3.5,text,rotation:0})
 })
}
function refresh(){
 byId('count').textContent=next.listEntities({type:'TEXT'}).length+t(' of 3 notes copied',' / 3 条批注已迁移')
 byId('undo').disabled=!next.history.canUndo||next.listEntities({type:'TEXT'}).length===0
 byId('redo').disabled=!next.history.canRedo
}
const editor=createKJDrawEditor(byId('drawing'),{sdk,document:next,theme:'dark',locale:zh?'zh-CN':'en',grid:false,layers:false,properties:false,onChange:refresh})
await editor.ready
editor.fit()
byId('compare').disabled=false
byId('compare').onclick=()=>editor.workbench.openBaseReview(previous).addEventListener('close',refresh)
for(const name of ['undo','redo'])byId(name).onclick=async()=>{await editor.workbench.execute(name.toUpperCase());refresh()}
byId('export').disabled=false
byId('export').onclick=async()=>{await editor.workbench.save('DXF')}
refresh()
