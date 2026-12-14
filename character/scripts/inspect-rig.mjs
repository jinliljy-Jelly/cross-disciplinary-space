import fs from 'node:fs';import * as T from 'three';
const b=fs.readFileSync('public/models/character.glb');const d=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString());
const nodes=d.nodes.map(n=>{const o=new T.Object3D();o.name=n.name;if(n.translation)o.position.fromArray(n.translation);if(n.rotation)o.quaternion.fromArray(n.rotation);if(n.scale)o.scale.fromArray(n.scale);if(n.matrix)o.applyMatrix4(new T.Matrix4().fromArray(n.matrix));return o});
d.nodes.forEach((n,i)=>n.children?.forEach(c=>nodes[i].add(nodes[c])));const scene=new T.Scene();for(const i of d.scenes[d.scene??0].nodes)scene.add(nodes[i]);scene.updateMatrixWorld(true);
for(const name of ['Head','Neck','RightShoulder','RightArm','RightForeArm','RightHand','LeftHand']){const o=nodes.find(n=>n.name==='mixamorig:'+name);const q=o.getWorldQuaternion(new T.Quaternion());console.log(name,'pos',o.getWorldPosition(new T.Vector3()).toArray().map(n=>+n.toFixed(3)),'axes', ['x','y','z'].map((a,i)=>new T.Vector3(...[0,1,2].map(j=>i===j?1:0)).applyQuaternion(q).toArray().map(n=>+n.toFixed(3))))}
console.log('textures',d.images?.map(x=>x.mimeType));
