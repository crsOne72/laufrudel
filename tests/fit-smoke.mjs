// Exercise our file import through Garmin's real decoder with a synthetic running session.
import {readFile} from '../public/src/importer.js';
import assert from 'node:assert/strict';
const def=[0x40,0,0,18,0,4,2,4,0x86,5,1,0,9,4,0x86,8,4,0x86];
const payload=Buffer.alloc(14);payload[0]=0;payload.writeUInt32LE(1100000000,1);payload[5]=1;payload.writeUInt32LE(500000,6);payload.writeUInt32LE(1800000,10);
const header=Buffer.alloc(12);header[0]=12;header[1]=0x20;header.writeUInt16LE(2100,2);header.writeUInt32LE(def.length+payload.length,4);header.write('.FIT',8);
const source=Buffer.concat([header,Buffer.from(def),payload]);let crc=0;for(const byte of source){crc^=byte;for(let i=0;i<8;i++)crc=(crc&1)?(crc>>>1)^0xa001:crc>>>1}
const trailer=Buffer.alloc(2);trailer.writeUInt16LE(crc);const fit=new File([source,trailer],'Uhrenlauf.fit');const {runs:[activity]}=await readFile(fit);assert.equal(activity.km,5);assert.equal(activity.duration,1800);assert.equal(activity.source,'FIT');
