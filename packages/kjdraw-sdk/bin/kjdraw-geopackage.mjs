#!/usr/bin/env node
import { DatabaseSync } from 'node:sqlite'
import { linkSync,readFileSync,unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDXFFileAdapter } from '../src/dxf-adapter.js'
const wgs='GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433],AUTHORITY["EPSG","4326"]]'
const merc='PROJCS["WGS 84 / Pseudo-Mercator",'+wgs+',PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +units=m +nadgrids=@null +wktext +no_defs"],AUTHORITY["EPSG","3857"]]'
function feature(e,srs){
 const p=e.payload
 if((p.elevation??0)!==0 || (p.thickness??0)!==0 || [p.extrusion,p.normal,p.extrusionDirection].some(n=>n&&String(n)!=='0,0,1'))throw Error('Expected flat XY geometry')
 const code=e.type==='POINT'?1:p.closed?3:2
 let pts
 if(e.type==='POINT')pts=[p.position]
 else if(e.type==='LINE')pts=[p.start,p.end]
 else if(e.type==='LWPOLYLINE'&&p.vertices.every(v=>!v.bulge&&!v.startWidth&&!v.endWidth)){
 pts=p.vertices.map(v=>v.point)
 if(p.closed&&String(pts[0])!==String(pts.at(-1)))pts.push(pts[0])
 }else throw Error('Unsupported GeoPackage entity '+e.type)
 if(pts.length<[0,1,2,4][code])throw Error('Insufficient vertices')
 const b=Buffer.alloc(13+4*(code-1)+16*pts.length)
 b.write('GP');b[3]=1;b.writeInt32LE(srs,4);b[8]=1;b.writeUInt32LE(code,9)
 let pos=13
 if(code===3){b.writeUInt32LE(1,pos);pos+=4}
 if(code!==1){b.writeUInt32LE(pts.length,pos);pos+=4}
 for(const [x,y,z=0] of pts){
 if(z!==0||![x,y].every(Number.isFinite)||srs===4326&&(Math.abs(x)>180||Math.abs(y)>90)||srs===3857&&(Math.abs(x)>20037509||Math.abs(y)>20048967))throw Error('Coordinates outside target CRS')
 b.writeDoubleLE(x,pos);b.writeDoubleLE(y,pos+8);pos+=16
 }
 return b
}
/** Coordinates must already be in the indicated CRS. No reprojection. */
export function writeGeoPackage(doc,path,{epsg,layer}){
 if(![4326,3857].includes(epsg)||!layer)throw Error('Specify EPSG 4326 or 3857 and a drawing layer')
 const id=doc.getTable('layers').records.find(e=>e.name===layer)?.id
 if(!id)throw Error('Layer not found')
 const rows=doc.listEntities({ownerId:doc.modelSpaceId}).filter(e=>e.payload.layerId===id)
 if(!rows.length)throw Error('No features on layer')
 const tmp=resolve(path)+'.'+randomUUID()+'.tmp'
 const db=new DatabaseSync(tmp)
 try{
 db.exec(`PRAGMA application_id=0x47504b47;PRAGMA user_version=10300;PRAGMA foreign_keys=ON;BEGIN;
 CREATE TABLE gpkg_spatial_ref_sys(srs_name TEXT NOT NULL,srs_id INTEGER NOT NULL PRIMARY KEY,organization TEXT NOT NULL,organization_coordsys_id INTEGER NOT NULL,definition TEXT NOT NULL,description TEXT);
 CREATE TABLE gpkg_contents(table_name TEXT NOT NULL PRIMARY KEY,data_type TEXT NOT NULL,identifier TEXT UNIQUE,description TEXT DEFAULT '',last_change DATETIME NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),min_x DOUBLE,min_y DOUBLE,max_x DOUBLE,max_y DOUBLE,srs_id INTEGER REFERENCES gpkg_spatial_ref_sys(srs_id));
 CREATE TABLE gpkg_geometry_columns(table_name TEXT NOT NULL REFERENCES gpkg_contents(table_name),column_name TEXT NOT NULL,geometry_type_name TEXT NOT NULL,srs_id INTEGER NOT NULL REFERENCES gpkg_spatial_ref_sys(srs_id),z TINYINT NOT NULL,m TINYINT NOT NULL,PRIMARY KEY(table_name,column_name),UNIQUE(table_name));
 CREATE TABLE features(fid INTEGER PRIMARY KEY,geom GEOMETRY NOT NULL,source_id TEXT,handle TEXT,layer TEXT);`)
 const put=db.prepare('INSERT INTO gpkg_spatial_ref_sys VALUES(?,?,?,?,?,NULL)')
 for(const i of [-1,0])put.run(i?'Undefined Cartesian':'Undefined geographic',i,'NONE',i,'undefined')
 put.run('WGS 84',4326,'EPSG',4326,wgs)
 if(epsg===3857)put.run('WGS 84 / Pseudo-Mercator',3857,'EPSG',3857,merc)
 db.prepare("INSERT INTO gpkg_contents(table_name,data_type,identifier,srs_id) VALUES('features','features',?,?)").run(layer,epsg)
 db.prepare("INSERT INTO gpkg_geometry_columns VALUES('features','geom','GEOMETRY',?,0,0)").run(epsg)
 const insert=db.prepare('INSERT INTO features(geom,source_id,handle,layer) VALUES(?,?,?,?)')
 for(const e of rows)insert.run(feature(e,epsg),e.id,e.source?.originalHandle??e.handle??null,layer)
 db.exec('COMMIT')
 db.close()
 linkSync(tmp,path)
 return rows.length
 }finally{if(db.isOpen)db.close();unlinkSync(tmp)}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [input,dest,epsg,layer]=process.argv.slice(2)
 if(!input||!dest||!layer)throw Error('Usage: node kjdraw-geopackage.mjs input.dxf output.gpkg 3857 "layer name"')
 const doc=await createDXFFileAdapter().read(readFileSync(input))
 console.log(writeGeoPackage(doc,dest,{epsg:Number(epsg),layer}),'features written')
}
