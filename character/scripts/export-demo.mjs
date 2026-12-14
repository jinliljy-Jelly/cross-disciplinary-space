import * as T from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {writeFile} from 'node:fs/promises';
// A local, explicitly labelled stand-in. This is not a Tripo-generated asset.
class NodeFileReader {
  readAsArrayBuffer(blob){blob.arrayBuffer().then(data=>{this.result=data;this.onloadend?.()})}
  readAsDataURL(blob){blob.arrayBuffer().then(data=>{this.result=`data:${blob.type};base64,${Buffer.from(data).toString('base64')}`;this.onloadend?.()})}
}
globalThis.FileReader=NodeFileReader;
const scene=new T.Scene();
const bones=[];
function bone(name,parent,pos){const b=new T.Bone();b.name=name;b.position.set(...pos);parent.add(b);bones.push(b);return b}
const hips=bone('Hips',scene,[0,.8,0]);
const spine=bone('Spine',hips,[0,.32,0]);
const neck=bone('Neck',spine,[0,.47,0]);
const head=bone('Head',neck,[0,.12,0]);
const shoulder=bone('RightShoulder',spine,[-.22,.32,0]);
const arm=bone('RightArm',shoulder,[-.09,0,0]);
const fore=bone('RightForeArm',arm,[0,-.3,0]);
const left=bone('LeftArm',spine,[.31,.32,0]);
scene.updateMatrixWorld(true);
const skeleton=new T.Skeleton(bones);
const colors={suit:0x30374d,skin:0xf4be8f,hair:0x66646c,white:0xf6f2e9,tie:0x426ca7,shoe:0x333438,eye:0x332c2a,metal:0xa9a8a1};
function piece(name,b,geo,offset,scale,color,rotation=[0,0,0]){
  const p=b.getWorldPosition(new T.Vector3()).add(new T.Vector3(...offset));
  geo.applyMatrix4(new T.Matrix4().compose(p,new T.Quaternion().setFromEuler(new T.Euler(...rotation)),new T.Vector3(...scale)));
  const count=geo.attributes.position.count;const indices=new Uint16Array(count*4),weights=new Float32Array(count*4);
  for(let i=0;i<count;i++){indices[i*4]=bones.indexOf(b);weights[i*4]=1}
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  const mesh=new T.SkinnedMesh(geo,new T.MeshStandardMaterial({color,roughness:.68,metalness:color===colors.metal?.65:0}));mesh.name=name;scene.add(mesh);mesh.bind(skeleton);return mesh;
}
const sphere=()=>new T.SphereGeometry(1,24,16);
const ell=(name,b,pos,scale,color)=>piece(name,b,sphere(),pos,scale,color);
ell('Jacket',spine,[0,.09,0],[.29,.4,.17],colors.suit);
for(const x of [-.14,.14]){ell('Trousers',hips,[x,-.32,0],[.115,.4,.13],colors.suit);ell('Shoes',hips,[x,-.72,.065],[.135,.09,.2],colors.shoe)}
ell('Shirt',spine,[0,.27,.16],[.115,.18,.025],colors.white);
piece('Tie',spine,new T.CylinderGeometry(.037,.065,.27,4),[0,.2,.19],[1,1,.35],colors.tie);
for(const [i,y]of [0,-.12].entries())ell(`Button${i}`,spine,[.025,y,.174],[.018,.018,.012],0x1f2638);
ell('NeckSkin',neck,[0,.06,0],[.09,.12,.09],colors.skin);
ell('Face',head,[0,.24,.015],[.43,.39,.32],colors.skin);
ell('HairCap',head,[0,.43,-.045],[.435,.24,.31],colors.hair);
for(let i=0;i<11;i++){
  const x=-.33+i*.064;
  piece(`HairLock${i}`,head,sphere(),[x,.49-Math.abs(x)*.17,.21],[.075,.17,.055],i%3===0?0xa09da4:colors.hair,[0,0,-.7]);
}
for(const x of [-.43,.43])ell('Ear',head,[x,.23,0],[.075,.105,.065],colors.skin);
for(const x of [-.16,.16]){
 ell('Eye',head,[x,.25,.305],[.043,.068,.025],colors.eye);
 ell('Eyebrow',head,[x,.365,.29],[.065,.018,.018],colors.hair);
 piece('Glasses',head,new T.TorusGeometry(1,.035,8,32),[x,.26,.345],[.145,.115,.1],colors.metal);
}
piece('Bridge',head,new T.CylinderGeometry(.009,.009,.06,8),[0,.28,.35],[1,1,1],colors.metal,[0,0,Math.PI/2]);
ell('Nose',head,[0,.19,.35],[.052,.042,.04],0xe6a075);
piece('Smile',head,new T.TorusGeometry(.075,.008,8,20,Math.PI*.7),[.035,.12,.315],[1,1,1],colors.eye,[0,0,Math.PI*1.15]);
for(const [b,side]of [[arm,-1],[left,1]]){
 ell('Sleeve',b,[side*.015,-.145,0],[.105,.21,.115],colors.suit);
 if(b===left){ell('LeftCuff',b,[.015,-.34,0],[.085,.07,.09],colors.white);ell('LeftHand',b,[.015,-.43,0],[.095,.105,.095],colors.skin)}
}
ell('RightSleeveLower',fore,[0,-.09,0],[.09,.15,.105],colors.suit);
ell('RightCuff',fore,[0,-.215,0],[.085,.045,.09],colors.white);
ell('RightHand',fore,[0,-.3,0],[.095,.105,.095],colors.skin);
scene.updateMatrixWorld(true);
const result=await new GLTFExporter().parseAsync(scene,{binary:true});
await writeFile(new URL('../public/models/demo-academician.glb',import.meta.url),Buffer.from(result));
console.log(`Wrote demo-academician.glb (${result.byteLength} bytes). Local procedural stand-in; not Tripo output.`);
