// 清除头部区域顶点上的手臂骨骼蒙皮权重（防止举手时脑袋变形）。
// 直接在 GLB 二进制层面处理（含 EXT_meshopt_compression 解压），不经过 DOM/纹理解码。
// 用法: node scripts/fix-head-weights.mjs <model.glb> [backupDir]
import fs from 'node:fs';
import path from 'node:path';
import {Vector3,Matrix4,Quaternion} from 'three';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

const file=process.argv[2];
const backupDir=process.argv[3];
if(!file){console.error('usage: node scripts/fix-head-weights.mjs <model.glb> [backupDir]');process.exit(1)}
await MeshoptDecoder.ready;

const b=fs.readFileSync(path.resolve(file));
const jsonLen=b.readUInt32LE(12);
const json=JSON.parse(b.subarray(20,20+jsonLen).toString());
const binDataStart=20+jsonLen+8;
const bin=b.subarray(binDataStart,binDataStart+b.readUInt32LE(20+jsonLen));

// 1) 解压所有 bufferView（meshopt 的解成普通数据，其余原样），拼成一个大 buffer
const chunks=[];
for(const bv of json.bufferViews){
 if(bv.extensions?.EXT_meshopt_compression){
  const ext=bv.extensions.EXT_meshopt_compression;
  const src=bin.subarray(ext.byteOffset,ext.byteOffset+ext.byteLength);
  const dst=new Uint8Array(ext.count*ext.byteStride);
  MeshoptDecoder.decodeGltfBuffer(dst,ext.count,ext.byteStride,src,ext.mode,ext.filter);
  chunks.push(dst);
  delete bv.extensions;
  delete bv.byteLength;
 }else{
  chunks.push(bin.subarray(bv.byteOffset??0,(bv.byteOffset??0)+bv.byteLength));
 }
}
let offset=0;const offsets=[];
for(const c of chunks){offsets.push(offset);offset=(offset+c.length+3)&~3}
const out=new Uint8Array(offset);
chunks.forEach((c,i)=>out.set(c,offsets[i]));
json.bufferViews.forEach((bv,i)=>{
 bv.buffer=0;bv.byteOffset=offsets[i];
 if(bv.byteLength===undefined)bv.byteLength=chunks[i].length;
});
json.buffers=[{byteLength:out.length}];
json.extensionsRequired=(json.extensionsRequired||[]).filter(e=>e!=='EXT_meshopt_compression');
json.extensionsUsed=(json.extensionsUsed||[]).filter(e=>e!=='EXT_meshopt_compression');

// 2) 访问器读取辅助
const acc=i=>{
 const a=json.accessors[i];const bv=json.bufferViews[a.bufferView];
 const comp={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[a.type];
 const arrType=a.componentType===5126?Float32Array:(a.componentType===5123?Uint16Array:Uint8Array);
 return new arrType(out.buffer,out.byteOffset+bv.byteOffset+(a.byteOffset||0),a.count*comp);
};

// 3) 计算头部骨骼绑定位置（节点 TRS 即绑定姿势）
const nodes=json.nodes;
const nameToIdx={};nodes.forEach((n,i)=>nameToIdx[n.name]=i);
const mats=nodes.map(()=>new Matrix4());
(function compute(i,parent){
 const n=nodes[i];const m=new Matrix4();
 if(n.matrix)m.fromArray(n.matrix);
 else m.compose(new Vector3(...(n.translation||[0,0,0])),new Quaternion(...(n.rotation||[0,0,0,1])),new Vector3(...(n.scale||[1,1,1])));
 m.premultiply(parent);mats[i].copy(m);(n.children||[]).forEach(c=>compute(c,m));
})(json.scenes[json.scene??0].nodes[0],new Matrix4());
// 头部骨骼绑定位置：IBM 按 skin.joints[] 下标索引（不是节点索引！）
const prim0=json.meshes[0].primitives[0];
const skinIdx=(json.nodes.find(n=>n.skin!==undefined)?.skin)??0;
const skinJointNodes=json.skins[skinIdx].joints;           // ibm 下标 s -> 节点下标
const ibmIdxOf={};skinJointNodes.forEach((n,s)=>ibmIdxOf[n]=s); // 节点下标 -> ibm 下标
const ibm=acc(json.skins[skinIdx].inverseBindMatrices);
const headPos=new Vector3().setFromMatrixPosition(new Matrix4().fromArray(ibm,ibmIdxOf[nameToIdx['mixamorig:Head']]*16).invert());

const prim=json.meshes[0].primitives[0];
const pos=acc(prim.attributes.POSITION);
const joints=acc(prim.attributes.JOINTS_0);
const weights=acc(prim.attributes.WEIGHTS_0);
// JOINTS_0 存的也是 skin.joints 下标（ibm 下标），手臂骨骼集合经映射转换
const armIdx=new Set(['mixamorig:RightArm','mixamorig:RightShoulder','mixamorig:RightForeArm']
 .map(n=>ibmIdxOf[nameToIdx[n]]).filter(x=>x!==undefined));
const headIdx=ibmIdxOf[nameToIdx['mixamorig:Head']];
const RADIUS=0.30;

let cleaned=0,renorm=0,rehead=0;
for(let v=0;v<pos.length/3;v++){
 const d=Math.hypot(pos[v*3]-headPos.x,pos[v*3+1]-headPos.y,pos[v*3+2]-headPos.z);
 if(d>RADIUS)continue;
 let touched=false,rest=0;
 for(let k=0;k<4;k++){
  if(armIdx.has(joints[v*4+k])){weights[v*4+k]=0;touched=true}
  else rest+=weights[v*4+k];
 }
 if(!touched)continue;
 cleaned++;
 if(rest>1e-4){
  for(let k=0;k<4;k++)weights[v*4+k]/=rest;
  renorm++;
 }else{
  joints[v*4]=headIdx;weights[v*4]=1;
  rehead++;
 }
}
console.log(`头部顶点 ${cleaned} 个被清理（${renorm} 个重归一化，${rehead} 个整体归给 Head）`);
if(cleaned===0){console.log('无需修改');process.exit(0)}

if(backupDir){
 fs.mkdirSync(backupDir,{recursive:true});
 const backup=path.join(backupDir,path.basename(file));
 fs.copyFileSync(file,backup);
 console.log('已备份原文件到',backup);
}

// 4) 重组 GLB
const jsonChunk=Buffer.from(JSON.stringify(json));
const jsonPadded=Buffer.concat([jsonChunk,Buffer.alloc((4-jsonChunk.length%4)%4,0x20)]);
const binPadded=Buffer.concat([Buffer.from(out),Buffer.alloc((4-out.length%4)%4,0)]);
const total=12+8+jsonPadded.length+8+binPadded.length;
const glb=Buffer.alloc(total);
glb.writeUInt32LE(0x46546C67,0);glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8);
glb.writeUInt32LE(jsonPadded.length,12);glb.writeUInt32LE(0x4E4F534A,16);
jsonPadded.copy(glb,20);
glb.writeUInt32LE(binPadded.length,20+jsonPadded.length);glb.writeUInt32LE(0x004E4942,24+jsonPadded.length);
binPadded.copy(glb,28+jsonPadded.length);
fs.writeFileSync(file,glb);
console.log('已写回',file,glb.length,'字节');
