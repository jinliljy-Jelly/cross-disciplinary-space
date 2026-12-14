import './style.css';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {PoseController,mapRig,roles,validateConfig,type RigConfig,type Role,type Axis} from './pose';

const base=import.meta.env.BASE_URL;
const labels:Record<Role,string>={neck:'颈部',head:'头部',rightShoulder:'右肩',rightUpperArm:'右上臂',rightForeArm:'右前臂'};
document.querySelector<HTMLDivElement>('#app')!.innerHTML=`
<header><a class="brand" href="./"><span class="brand-icon">A</span> CHARACTER LAB <span class="divider">/</span><span class="brand-sub">人物动作实验室</span></a><span class="tag">THREE.JS · LOCAL VIEWER</span></header>
<main>
<section class="intro"><div><p class="eyebrow">ACADEMICIAN / 001</p><h1>院士 A<span>，很高兴见到你。</span></h1><p class="subtitle">从一个形象，到一次生动的互动。</p></div><select id="character-select" class="outline" aria-label="选择人物"><option value="a">院士 A</option><option value="b">院士 B</option><option value="stu-a" selected>学生 A</option><option value="stu-b">学生 B</option><option value="stu-c">学生 C</option></select><button id="import" class="outline">＋ 导入人物 GLB</button><input id="file" type="file" accept=".glb" hidden></section>
<div class="workspace"><section class="stage-card"><div class="stage-top"><span><i id="status-dot"></i> <span id="model-label">正在加载人物</span></span><button id="camera" class="text-button">↺ 重置视角</button></div><div id="viewport" aria-label="可旋转缩放的三维人物"></div><div id="loading" role="status"><span class="spinner"></span><p id="loading-text">准备人物场景…</p></div><div class="stage-bottom"><span id="pose-label">初始姿势</span><span>拖动旋转 · 滚轮 / 双指缩放</span></div></section>
<aside><section class="panel actions"><p class="eyebrow">MAKE A CONNECTION</p><h2>打个招呼吧</h2><p class="muted">选择一个动作，看看他的回应。</p><button id="nod" class="action"><span class="action-icon">↓↑</span><span><strong>点头</strong><small>轻轻点头，表达认同</small></span><span class="arrow">↗</span></button><button id="raise" class="action"><span class="action-icon">✋</span><span><strong>举右手</strong><small>抬起右手，保持姿势</small></span><span class="arrow">↗</span></button><button id="reset" class="reset">↺ 恢复初始姿势</button><p id="feedback" role="status" aria-live="polite">正在准备骨骼控制…</p></section>
<section class="panel reference"><div><p class="eyebrow">CHARACTER REFERENCE</p><h2>形象档案</h2></div><a href="${base}reference/academician.png" target="_blank" rel="noopener"><img src="${base}reference/academician.png" alt="院士 A 参考图：灰发、眼镜、深色西装及蓝领带"></a><div class="chips"><span>灰白短发</span><span>金属眼镜</span><span>蓝色领带</span></div><p class="muted" id="source-note">当前为本地程序制作的绑定示例，用于验证动作；并非 Tripo 生成结果。</p></section></aside></div>
<details class="panel rig"><summary>骨骼与动作校准 <span>导入 Tripo 模型后可调整</span></summary><p class="muted">选择实际骨骼和局部旋转轴。先用小角度测试，再调整至合适幅度。应用配置会恢复初始姿势。</p><div class="rig-table"><div class="rig-row rig-heading"><span>关节</span><span>模型骨骼</span><span>局部轴</span><span>角度 °</span></div><div id="rig-fields"></div></div><div class="rig-footer"><button id="apply" class="outline">应用配置</button><button id="export-config" class="text-button">导出配置 ↓</button><button id="import-config" class="text-button">导入配置 ↑</button><input id="config-file" type="file" accept=".json" hidden><label><input id="skeleton" type="checkbox"> 显示骨骼</label><span id="rig-info"></span></div></details>
<footer><span>ACADEMICIAN A · INTERACTIVE CHARACTER STUDY</span><span>模型本地运行 · 无需 Tripo 凭据</span></footer>
</main>`;
const el=<E extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as E;
const feedback=(message:string)=>{el('feedback').textContent=message};
const buttons=['nod','raise','reset','apply','import','export-config','import-config'];
let controller:PoseController|undefined,character:T.Group|undefined,helper:T.SkeletonHelper|undefined;
let loading=false,loadVersion=0;
let selecting=false;
let characterProfile: {rotationY:number;restPose:Record<string,{axis:Axis;degrees:number}>;joints:RigConfig}|undefined;
const viewport=el('viewport');
const scene=new T.Scene();scene.background=new T.Color('#efeee8');
const camera=new T.PerspectiveCamera(34,1,.01,200);camera.position.set(3,2.1,5);
let renderer:T.WebGLRenderer;
try{renderer=new T.WebGLRenderer({antialias:true,alpha:false})}catch{el('loading-text').textContent='无法创建 WebGL 场景，请启用浏览器硬件加速后重试。';throw new Error('WebGL unavailable')}
renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;viewport.appendChild(renderer.domElement);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.target.set(0,1.05,0);controls.minDistance=1;controls.maxDistance=14;controls.maxPolarAngle=Math.PI*.51;
scene.add(new T.HemisphereLight(0xfff8ec,0x747c8c,2.7));
const key=new T.DirectionalLight(0xfff4e2,4);key.position.set(3,6,5);key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.camera.left=-3;key.shadow.camera.right=3;key.shadow.camera.top=4;key.shadow.camera.bottom=-2;key.shadow.normalBias=.025;scene.add(key);
const fill=new T.DirectionalLight(0xe3edff,2);fill.position.set(-4,3,-2);scene.add(fill);
const floor=new T.Mesh(new T.PlaneGeometry(200,200),new T.MeshStandardMaterial({color:0xefeee8,roughness:1}));floor.rotation.x=-Math.PI/2;floor.position.y=-.012;floor.receiveShadow=true;scene.add(floor);
const ring=new T.Mesh(new T.RingGeometry(.73,.735,96),new T.MeshBasicMaterial({color:0xc8cac2,side:T.DoubleSide}));ring.rotation.x=-Math.PI/2;ring.position.y=.001;scene.add(ring);
const loader=new GLTFLoader();const draco=new DRACOLoader().setDecoderPath(`${base}draco/`);loader.setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
const resize=()=>{const w=viewport.clientWidth,h=viewport.clientHeight;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix()};
const observer=new ResizeObserver(resize);observer.observe(viewport);
function frame(){
 const box=new T.Box3().setFromObject(character!);const size=box.getSize(new T.Vector3());const center=box.getCenter(new T.Vector3());
 controls.target.copy(center);const fit=Math.max(size.y,size.x/Math.max(camera.aspect,.1));const distance=fit/(2*Math.tan(T.MathUtils.degToRad(camera.fov/2)))*1.3;
 camera.position.copy(center).add(new T.Vector3(.12,.07,1).normalize().multiplyScalar(distance));controls.minDistance=distance*.4;controls.maxDistance=distance*3;controls.update();
}
function dispose(root:T.Object3D){
 const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>(),skeletons=new Set<T.Skeleton>();
 root.traverse(o=>{const m=o as T.Mesh;if(m.geometry)geometries.add(m.geometry);if(m.material)for(const mat of Array.isArray(m.material)?m.material:[m.material]){materials.add(mat);for(const value of Object.values(mat))if(value instanceof T.Texture)textures.add(value)}if((o as T.SkinnedMesh).isSkinnedMesh)skeletons.add((o as T.SkinnedMesh).skeleton)});
 for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const s of skeletons)s.dispose();for(const t of textures){const data=t.source.data;if(typeof ImageBitmap!=='undefined'&&data instanceof ImageBitmap)data.close();t.dispose()}
}
function renderFields(){
 if(!character||!controller)return;
 const bones:T.Bone[]=[];character.traverse(o=>{if((o as T.Bone).isBone)bones.push(o as T.Bone)});
 const container=el('rig-fields');container.replaceChildren();
 for(const role of roles){
  const row=document.createElement('div');row.className='rig-row';
  const label=document.createElement('label');label.textContent=labels[role];label.htmlFor=`bone-${role}`;
  const select=document.createElement('select');select.id=`bone-${role}`;select.setAttribute('aria-label',`${labels[role]}骨骼`);select.add(new Option('未映射',''));for(const b of bones)select.add(new Option(b.name,b.name));select.value=controller.config[role].bone;
  const axis=document.createElement('select');axis.id=`axis-${role}`;axis.setAttribute('aria-label',`${labels[role]}旋转轴`);for(const a of ['x','y','z'])axis.add(new Option(a.toUpperCase(),a));axis.value=controller.config[role].axis;
  const degrees=document.createElement('input');degrees.type='number';degrees.min='-180';degrees.max='180';degrees.step='1';degrees.id=`degrees-${role}`;degrees.setAttribute('aria-label',`${labels[role]}角度`);degrees.value=String(controller.config[role].degrees);
  row.append(label,select,axis,degrees);container.append(row);
 }
 el('rig-info').textContent=`${bones.length} 根骨骼 · ${roles.filter(r=>controller!.config[r].bone).length}/5 已映射`;
}
function updateUI(){
 const busy=loading||selecting||!!controller?.busy;
 el<HTMLSelectElement>('character-select').disabled=busy;
 for(const id of buttons)el<HTMLButtonElement>(id).disabled=busy||(!controller&&id!=='import');
 el<HTMLButtonElement>('nod').disabled=busy||!controller?.canNod;
 el<HTMLButtonElement>('raise').disabled=busy||!controller?.canRaise;
 for(const input of el('rig-fields').querySelectorAll<HTMLInputElement|HTMLSelectElement>('input, select'))input.disabled=busy;
 el('pose-label').textContent=loading?'加载中':controller?.busy?'动作进行中…':controller?.raised?'右手举起 · 保持中':'初始姿势';
}
async function load(url:string,title:string,isDemo:boolean, useProfile=false){
 const version=++loadVersion;loading=true;updateUI();el('loading').hidden=false;el('loading-text').textContent='正在加载人物…';
 try{
  const gltf=await loader.loadAsync(url,event=>{if(version!==loadVersion)return;el('loading-text').textContent=event.total?`加载人物 ${Math.round(event.loaded/event.total*100)}%`:`已读取 ${(event.loaded/1024/1024).toFixed(1)} MB`});
  if(version!==loadVersion){dispose(gltf.scene);return}
  const candidate=gltf.scene;
  if(useProfile && characterProfile){
   candidate.rotation.y+=T.MathUtils.degToRad(characterProfile.rotationY);
   const detected=mapRig(candidate);
   for(const [suffix,offset] of Object.entries(characterProfile.restPose)){
    let joint:T.Bone|undefined;candidate.traverse(o=>{if((o as T.Bone).isBone&&o.name.replace(/^mixamorig\d*[:_]?/i,'')===suffix)joint=o as T.Bone});
    if(joint)joint.quaternion.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(offset.axis==='x'?1:0,offset.axis==='y'?1:0,offset.axis==='z'?1:0),T.MathUtils.degToRad(offset.degrees)));
   }
   // Resolve sanitized GLTFLoader names rather than depending on colon retention.
   for(const role of roles)characterProfile.joints[role].bone=detected[role].bone;
  }
  candidate.updateMatrixWorld(true);const initialBox=new T.Box3().setFromObject(candidate);const size=initialBox.getSize(new T.Vector3());
  if(initialBox.isEmpty()||!Number.isFinite(size.y)||size.y<=0){dispose(candidate);throw new Error('模型没有有效的可见几何体')}
  // Normalize in a separate parent; preserve imported bone-local transforms.
  const wrapper=new T.Group();wrapper.add(candidate);wrapper.scale.setScalar(2.35/size.y);wrapper.updateMatrixWorld(true);
  const box=new T.Box3().setFromObject(wrapper);const center=box.getCenter(new T.Vector3());wrapper.position.set(-center.x,-box.min.y,-center.z);wrapper.updateMatrixWorld(true);
  wrapper.traverse(o=>{const m=o as T.Mesh;if(m.isMesh){m.castShadow=true;m.receiveShadow=true}});
  if(helper){scene.remove(helper);helper.dispose();helper=undefined}
  if(character){scene.remove(character);dispose(character)}
  character=wrapper;scene.add(wrapper);controller=new PoseController(wrapper,useProfile && characterProfile?validateConfig(characterProfile.joints,wrapper):mapRig(wrapper));
  helper=new T.SkeletonHelper(candidate);helper.visible=el<HTMLInputElement>('skeleton').checked;scene.add(helper);
  el('model-label').textContent=title;el('source-note').textContent=isDemo?'当前为本地程序制作的绑定示例，用于验证动作；并非 Tripo 生成结果。':(useProfile?'Tripo 根据人物参考图生成，已完成人形绑定。点头、举手由 Three.js 实时驱动。':'已加载本地 GLB，可在下方校准骨骼和动作。');
  renderFields();resize();frame();el('loading').hidden=true;
  feedback(controller.canNod&&controller.canRaise?'人物已就绪，试着点头或举手。':'人物已加载。部分骨骼未映射，请在下方校准后尝试动作。');
 }catch(error){
  el('loading').hidden=true;feedback(`加载失败：${error instanceof Error?error.message:'请检查 GLB 文件'}。可以重新导入。`);
 }finally{if(version===loadVersion){loading=false;updateUI()}}
}
for(const kind of ['nod','raise','reset'] as const)el(kind).onclick=()=>{if(controller?.play(kind))feedback(kind==='nod'?'正在点头回应…':kind==='raise'?'正在举起右手…':'正在恢复初始姿势…');updateUI()};
el('camera').onclick=()=>{if(character)frame()};
el('import').onclick=()=>el<HTMLInputElement>('file').click();
el<HTMLInputElement>('file').onchange=async(event)=>{
 const input=event.target as HTMLInputElement,file=input.files?.[0];if(!file)return;
 if(!file.name.toLowerCase().endsWith('.glb')){feedback('请导入自包含的 .glb 文件。');input.value='';return}
 const url=URL.createObjectURL(file);try{await load(url,file.name,false)}finally{URL.revokeObjectURL(url);input.value=''}
};
el('apply').onclick=()=>{
 if(!controller||!character)return;
 try{const config=Object.fromEntries(roles.map(role=>[role,{bone:el<HTMLSelectElement>(`bone-${role}`).value,axis:el<HTMLSelectElement>(`axis-${role}`).value as Axis,degrees:el<HTMLInputElement>(`degrees-${role}`).valueAsNumber}])) as RigConfig;
  const valid=validateConfig(config,character);controller.resetImmediately();controller.config=valid;renderFields();feedback('配置已应用，人物已复位。请测试动作方向。');updateUI()
 }catch(error){feedback((error as Error).message)}
};
el('export-config').onclick=()=>{if(!controller)return;const url=URL.createObjectURL(new Blob([JSON.stringify(controller.config,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='rig-config.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
el('import-config').onclick=()=>el<HTMLInputElement>('config-file').click();
el<HTMLInputElement>('config-file').onchange=async(event)=>{const input=event.target as HTMLInputElement;try{const file=input.files?.[0];if(!file||!character||!controller)return;const value=validateConfig(JSON.parse(await file.text()),character);controller.resetImmediately();controller.config=value;renderFields();feedback('骨骼配置已导入。');updateUI()}catch(error){feedback(`配置导入失败：${(error as Error).message}`)}finally{input.value=''}};
el<HTMLInputElement>('skeleton').onchange=()=>{if(helper)helper.visible=el<HTMLInputElement>('skeleton').checked};
let previous=performance.now();renderer.setAnimationLoop(now=>{const dt=Math.min((now-previous)/1000,.05);previous=now;const wasBusy=controller?.busy;controller?.update(dt);if(wasBusy&&!controller?.busy)feedback(controller?.raised?'右手已举起。可以复位，或选择下一个动作。':'动作完成，已回到初始姿势。');controls.update();updateUI();renderer.render(scene,camera)});
window.addEventListener('pagehide',()=>{renderer.setAnimationLoop(null);observer.disconnect();controls.dispose();draco.dispose();helper?.dispose();if(character)dispose(character);renderer.dispose()},{once:true});
const CHARACTERS:Record<string,{label:string;index:string;glb:string;profile:string;reference:string;tags:string[];tripo:boolean}>={
 a:{label:'院士 A',index:'001',glb:'character.glb',profile:'character-profile.json',reference:'academician.png',tags:['灰白短发','金属眼镜','蓝色领带'],tripo:true},
 b:{label:'院士 B',index:'002',glb:'character-b.glb',profile:'character-b-profile.json',reference:'academician-b.png',tags:['黑色短发','浓眉','高领内搭'],tripo:true},
 'stu-a':{label:'学生 A',index:'S01',glb:'stu-character-a.glb',profile:'stu-character-a-profile.json',reference:'stu-A.png',tags:['黑发短发','浅色衬衫','深色长裤'],tripo:true},
 'stu-b':{label:'学生 B',index:'S02',glb:'stu-character-b.glb',profile:'stu-character-b-profile.json',reference:'stu-B.png',tags:['黑色短发','深蓝T恤','牛仔裤'],tripo:true},
 'stu-c':{label:'学生 C',index:'S03',glb:'stu-character-c.glb',profile:'stu-character-c-profile.json',reference:'stu-C.png',tags:['长发','格纹衬衫','休闲裤'],tripo:true}
};
async function start(id: string = 'stu-a'){
  selecting=true;updateUI();const c=CHARACTERS[id]??CHARACTERS['stu-a'];
 try{const response=await fetch(`${base}models/${c.profile}`);if(!response.ok)throw new Error('无法读取人物动作配置');characterProfile=await response.json();await load(`${base}models/${c.glb}`,`${c.label} · Tripo 人物`,false,true);
 document.querySelector('h1')!.firstChild!.textContent=c.label;
 document.querySelector('.intro .eyebrow')!.textContent=`CHARACTER / ${c.index}`;
 document.querySelector('.brand-icon')!.textContent=c.label.replace(/^学生 |^院士 /,'');
 const ref=`${base}reference/${c.reference}`;
 const img=document.querySelector<HTMLImageElement>('.reference img')!;img.src=ref;img.alt=`${c.label} 角色设定图`;document.querySelector<HTMLAnchorElement>('.reference a')!.href=ref;
 document.querySelectorAll('.chips span').forEach((o,i)=>o.textContent=c.tags[i]);
 document.querySelector('footer span')!.textContent=`${c.label.toUpperCase()} · INTERACTIVE CHARACTER STUDY`;}catch(error){feedback(`人物配置加载失败：${(error as Error).message}。可手动导入 GLB。`);el('loading').hidden=true;}finally{selecting=false;updateUI()}
}
el<HTMLSelectElement>('character-select').onchange=async()=>{if(loading||selecting||controller?.busy)return;await start(el<HTMLSelectElement>('character-select').value)};
void start();
