// Exercise our file import through Garmin's real decoder with a synthetic running session.
import {readFile,trackFromZip} from '../public/src/importer.js';
import {decodeTrack} from '../public/src/model.js';
import assert from 'node:assert/strict';
const def=[0x40,0,0,18,0,4,2,4,0x86,5,1,0,9,4,0x86,8,4,0x86];
const payload=Buffer.alloc(14);payload[0]=0;payload.writeUInt32LE(1100000000,1);payload[5]=1;payload.writeUInt32LE(500000,6);payload.writeUInt32LE(1800000,10);
// GPS-Punkte (record): 4 km nach Norden
const recordDef=[0x41,0,0,20,0,3,253,4,0x86,0,4,0x85,1,4,0x85];
const semi=v=>Math.round(v*2**31/180);
const records=Array.from({length:401},(_,i)=>{const r=Buffer.alloc(13);r[0]=1;r.writeUInt32LE(1100000000+i*3,1);r.writeInt32LE(semi(51.48+i*10/111320),5);r.writeInt32LE(semi(7.21),9);return r});
const content=Buffer.concat([Buffer.from(def),payload,Buffer.from(recordDef),...records]);
const header=Buffer.alloc(12);header[0]=12;header[1]=0x20;header.writeUInt16LE(2100,2);header.writeUInt32LE(content.length,4);header.write('.FIT',8);
const source=Buffer.concat([header,content]);let crc=0;for(const byte of source){crc^=byte;for(let i=0;i<8;i++)crc=(crc&1)?(crc>>>1)^0xa001:crc>>>1}
const trailer=Buffer.alloc(2);trailer.writeUInt16LE(crc);const fit=new File([source,trailer],'Uhrenlauf.fit');const {runs:[activity]}=await readFile(fit);assert.equal(activity.km,5);assert.equal(activity.duration,1800);assert.equal(activity.source,'FIT');
const lats=decodeTrack(activity.track).flat().map(p=>p[0]);assert.ok(Math.min(...lats)>51.48+300/111320);assert.ok(Math.max(...lats)<51.48+3700/111320);
// Dieselbe Datei als ZIP, wie sie der Garmin-Abruf liefert
const body=Buffer.concat([source,trailer]),name=Buffer.from('1_ACTIVITY.fit');
const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(name.length,26);
const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt32LE(body.length,20);central.writeUInt16LE(name.length,28);
const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,10);end.writeUInt32LE(30+name.length+body.length,16);
const zip=Buffer.concat([local,name,body,central,name,end]);
assert.equal(await trackFromZip(zip.buffer.slice(zip.byteOffset,zip.byteOffset+zip.length)),activity.track);
