import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import * as T from 'three';import {readModel,norm} from '../scripts/skin-model-utils.mjs';import {PoseController,mapRig} from '../src/pose.ts';
const axis={x:new T.Vector3(1,0,0),y:new T.Vector3(0,1,0),z:new T.Vector3(0,0,1)};
test('Student B head and full hair stay stable during either arm raise; nod/reset preserved',async()=>{
const path=process.env.STUDENT_B_MODEL??'public/models/stu-character-b.glb';const {scene,meshes,bones}=await readModel(path);const profile=JSON.parse(await fs.readFile('public/models/stu-character-b-profile.json','utf8'));scene.rotation.y=profile.rotationY*Math.PI/180;scene.updateMatrixWorld(true);const headY=bones.Head.getWorldPosition(new T.Vector3()).y;const tracked=[];
for(const m of meshes){m.skeleton.update();const used=new Set(Array.from(m.geometry.index.array));for(const i of used){const world=m.localToWorld(m.getVertexPosition(i,new T.Vector3()));if(world.y>headY||m.material.name==='StudentB_CleanBrownHair')tracked.push({m,i});}}
const update=()=>{scene.updateMatrixWorld(true);for(const m of meshes)m.skeleton.update()};const positions=()=>{update();return tracked.map(s=>s.m.localToWorld(s.m.getVertexPosition(s.i,new T.Vector3())))};
for(const[n,o]of Object.entries(profile.restPose))bones[n].quaternion.multiply(new T.Quaternion().setFromAxisAngle(axis[o.axis],o.degrees*Math.PI/180));
const config=mapRig(scene);for(const role of Object.keys(config))config[role]={...profile.joints[role],bone:config[role].bone};const c=new PoseController(scene,config);const baseline=positions();
const stable=()=>{const p=positions();let max=0;for(let i=0;i<p.length;i++)max=Math.max(max,p[i].distanceTo(baseline[i]));assert.ok(max<1e-6,`Head/hair moved ${max}`)};
for(let repeat=0;repeat<20;repeat++){assert.ok(c.play('raise'));for(let i=0;i<10;i++){c.update(.1);stable()}c.play('reset');c.update(1);stable()}
for(const n of ['LeftShoulder','LeftArm','LeftForeArm'])bones[n].quaternion.multiply(new T.Quaternion().setFromAxisAngle(axis.x,-1));stable();c.resetImmediately();stable();
c.play('nod');c.update(.3);const nodded=positions();assert.ok(nodded.some((p,i)=>p.distanceTo(baseline[i])>.005),'Head must still follow nod');c.update(2);stable();console.log(`Validated ${tracked.length} used head/hair vertices, both arms and 20 cycles.`);
for(const m of meshes){const w=m.geometry.attributes.skinWeight;for(let i=0;i<w.count;i++){let sum=0;for(let j=0;j<4;j++)sum+=w.getComponent(i,j);assert.ok(Math.abs(sum-1)<.01)}}
});
