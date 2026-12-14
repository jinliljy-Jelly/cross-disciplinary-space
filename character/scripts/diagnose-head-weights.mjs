import fs from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
if(!globalThis.ProgressEvent)globalThis.ProgressEvent=class extends Event{constructor(type,init){super(type);Object.assign(this,init)}};
for(const id of ['a','b','c']){
const bytes=await fs.readFile(`public/models/stu-character-${id}.glb`);const len=bytes.readUInt32LE(12);const doc=JSON.parse(bytes.subarray(20,20+len).toString());const bin=bytes.subarray(28+len,28+len+bytes.readUInt32LE(20+len));
doc.buffers[0].uri='data:application/octet-stream;base64,'+bin.toString('base64');doc.materials=doc.materials.map(()=>({}));delete doc.images;delete doc.textures;
const {scene}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(JSON.stringify(doc),'');
const profile=JSON.parse(await fs.readFile(`public/models/stu-character-${id}-profile.json`,'utf8'));
scene.rotation.y=profile.rotationY*Math.PI/180;scene.updateMatrixWorld(true);
const norm=n=>n.replace(/^mixamorig\d*[:_]?/i,'');const bones={};const meshes=[];scene.traverse(o=>{if(o.isBone)bones[norm(o.name)]=o;if(o.isSkinnedMesh)meshes.push(o)});
const head=bones.Head;const cutoff=head.getWorldPosition(new T.Vector3()).y;
const headPath=[];for(let n=head;n;n=n.parent)headPath.push(n.name);
const axis={x:new T.Vector3(1,0,0),y:new T.Vector3(0,1,0),z:new T.Vector3(0,0,1)};
const samples=[];let total=0,headCount=0,armContaminated=0,maxArmWeight=0;const jointWeight={};
for(const m of meshes){m.skeleton.update();const p=m.geometry.attributes.position,si=m.geometry.attributes.skinIndex,sw=m.geometry.attributes.skinWeight;
for(let i=0;i<p.count;i++){total++;const world=m.localToWorld(m.getVertexPosition(i,new T.Vector3()));if(world.y<=cutoff)continue;headCount++;let armWeight=0;const influences=[];for(let j=0;j<4;j++){const w=sw.getComponent(i,j);if(w<1e-5)continue;const name=norm(m.skeleton.bones[si.getComponent(i,j)].name);influences.push([name,w]);jointWeight[name]=(jointWeight[name]??0)+w;if(/Right(Shoulder|Arm|ForeArm|Hand)/.test(name))armWeight+=w;}
if(armWeight>1e-5){armContaminated++;maxArmWeight=Math.max(maxArmWeight,armWeight)}samples.push({m,i,world,influences});}}
for(const[n,o]of Object.entries(profile.restPose))bones[n]?.quaternion.multiply(new T.Quaternion().setFromAxisAngle(axis[o.axis],o.degrees*Math.PI/180));scene.updateMatrixWorld(true);
for(const m of meshes)m.skeleton.update();
const before=samples.map(s=>s.m.localToWorld(s.m.getVertexPosition(s.i,new T.Vector3())));const headMatrix=head.matrixWorld.clone();
for(const role of ['rightShoulder','rightUpperArm','rightForeArm']){const o=profile.joints[role];bones[norm(o.bone)].quaternion.multiply(new T.Quaternion().setFromAxisAngle(axis[o.axis],o.degrees*Math.PI/180));}scene.updateMatrixWorld(true);for(const m of meshes)m.skeleton.update();
let moved=0,maxMove=0;const worst=[];samples.forEach((s,k)=>{const delta=s.m.localToWorld(s.m.getVertexPosition(s.i,new T.Vector3())).distanceTo(before[k]);if(delta>1e-5)moved++;maxMove=Math.max(maxMove,delta);worst.push({delta,position:s.world.toArray(),weights:s.influences})});worst.sort((a,b)=>b.delta-a.delta);
console.log(JSON.stringify({student:id,total,headCutoff:cutoff,headCount,armContaminated,maxArmWeight,headPath,headMatrixUnchanged:head.matrixWorld.equals(headMatrix),headVerticesMoved:moved,maxHeadMovement:maxMove,headRegionWeights:jointWeight,worst:worst.slice(0,3)},null,2));
}
