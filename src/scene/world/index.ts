import * as T from "three";
import { mulberry32 } from "../marsDome/noise";
import type { SceneSpec } from "../spec";
import { buildArchitecture } from "./architecture";
import { buildLandscape } from "./landscape";
import type { SurfaceLibrary } from "./surfaces";

function panorama(spec: SceneSpec, horizon: T.Color) {
  const direction = new T.Vector3(...spec.lighting.sunPosition).normalize();
  const material = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new T.Color(spec.environment.sky) },
      horizon: { value: horizon },
      floorColor: { value: new T.Color(spec.environment.ground) },
      sun: { value: direction },
      sunlight: { value: new T.Color(spec.lighting.sunColor) },
      ocean: { value: spec.plan?.world?.landscape === "seabed" },
      time: { value: 0 },
    },
    vertexShader: `
      varying vec3 direction;
      void main(){
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform vec3 zenith, horizon, floorColor, sun, sunlight;
      uniform float time;
      uniform bool ocean;
      varying vec3 direction;
      void main(){
        vec3 d = normalize(direction);
        float h = max(0., d.y);
        vec3 c = mix(horizon,zenith,pow(h,0.54));
        c = mix(floorColor,c,smoothstep(-0.48,0.,d.y));
        float facing = max(dot(d,sun),0.);
        if(ocean) {
          float angle = atan(d.x,d.z);
          float ray = sin(28.*angle + 2.*d.y + time*.15);
          ray += sin(57.*angle - 4.*d.y + time*.24);
          c += vec3(.09,.51,.66) * (0.3 + .12*ray) * smoothstep(-.12,.55,d.y);
          c += sunlight * .18 * pow(facing,9.);
        } else {
          c += sunlight*(.21*pow(facing,6.) + .76*pow(facing,100.) + 1.85*smoothstep(.9992,.9998,facing));
        }
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new T.Mesh(new T.SphereGeometry(2800, 32, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  return sky;
}

function motes(spec: SceneSpec) {
  const kind = spec.plan?.atmosphere?.particles ?? "none";
  if (kind === "none") return;
  const random = mulberry32(spec.seed ^ 743);
  const points: number[] = [];
  for (let i = 0; i < 340; i++) {
    const angle = random() * Math.PI * 2;
    const r = (spec.plan?.architecture ? 26 : 8) + random() * 32;
    points.push(Math.sin(angle) * r, 0.6 + random() * 12, Math.cos(angle) * r);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  const particles = new T.Points(
    geo,
    new T.PointsMaterial({
      color: kind === "plankton" ? "#91f1ff" : "#ffe1b3",
      size: 0.11,
      opacity: 0.52,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  return particles;
}

// 单独统计程序化环境中真实展开的几何开销，地形、玻璃、实例和远景都计入总三角面。
export function buildWorld(spec: SceneSpec, surfaces: SurfaceLibrary, high: boolean) {
  const plan = spec.plan!,
    world = plan.world!,
    air = plan.atmosphere;
  const root = new T.Group();
  root.name = "panorama";
  const horizon = new T.Color(air?.horizon ?? spec.environment.sky);
  const sky = panorama(spec, horizon);
  const landscape = buildLandscape(spec, surfaces, high);
  root.add(sky, landscape.root);
  const architecture = plan.architecture && buildArchitecture(plan.architecture, surfaces);
  if (architecture) root.add(architecture);
  const particles = motes(spec);
  if (particles) {
    if (!high) particles.geometry.setDrawRange(0, 120);
    root.add(particles);
  }
  const materials = new Set<T.Material>();
  let triangles = 0,
    instances = 0,
    meshes = 0;
  root.traverse((o) => {
    if (!(o instanceof T.Mesh || o instanceof T.Points)) return;
    // 环境装饰没有交互目标，避免鼠标移动时遍历数千个实例。
    o.raycast = () => {};
    const copies = o instanceof T.InstancedMesh ? o.count : 1;
    materials.add(o.material as T.Material);
    if (o instanceof T.Mesh) {
      meshes++;
      instances += copies;
      triangles += (copies * (o.geometry.index?.count ?? o.geometry.attributes.position.count)) / 3;
    }
  });
  const density = Math.max(2.1 / world.radius, air?.fogDensity ?? 2.6 / world.radius);
  const fog = new T.FogExp2(horizon, density);
  let reflection: T.WebGLRenderTarget | undefined;
  let mounted: T.Scene | undefined;
  function reflect(renderer: T.WebGLRenderer, size: number) {
    const env = new T.Scene();
    env.add(new T.Mesh(sky.geometry, sky.material));
    const pmrem = new T.PMREMGenerator(renderer);
    try {
      return pmrem.fromScene(env, 0, 1, 4200, { size });
    } finally {
      pmrem.dispose();
    }
  }
  return {
    root,
    triangles,
    instances,
    meshes,
    materials: materials.size,
    mount(scene: T.Scene, renderer: T.WebGLRenderer) {
      reflection = reflect(renderer, high ? 256 : 128);
      mounted = scene;
      scene.fog = fog;
      scene.background = horizon;
      scene.environmentIntensity = 0.74;
      renderer.toneMappingExposure = air?.exposure ?? 1.08;
      scene.environment = reflection.texture;
    },
    update(time: number, distance: number) {
      // 拉远时减轻相机与建筑之间的水雾，保留地平线的雾化。
      fog.density = Math.max(2.1 / world.radius, Math.min(density, 0.54 / distance));
      sky.material.uniforms.time.value = time;
      if (particles) {
        particles.rotation.y = time * 0.009;
        particles.position.y = Math.sin(time * 0.32) * 0.55;
      }
      landscape.update(time);
    },
    reduce(renderer: T.WebGLRenderer) {
      if (!high || !mounted) return;
      high = false;
      particles?.geometry.setDrawRange(0, 120);
      landscape.reduce();
      surfaces.reduce();
      const previous = reflection;
      reflection = reflect(renderer, 128);
      mounted.environment = reflection.texture;
      previous?.dispose();
    },
    dispose() {
      if (mounted && mounted.environment === reflection?.texture) {
        mounted.environment = null;
        mounted.environmentIntensity = 1;
      }
      reflection?.dispose();
      materials.forEach((m) => m.dispose());
      const geometries = new Set<T.BufferGeometry>();
      root.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points) geometries.add(o.geometry);
      });
      geometries.forEach((g) => g.dispose());
      root.removeFromParent();
    },
  };
}
