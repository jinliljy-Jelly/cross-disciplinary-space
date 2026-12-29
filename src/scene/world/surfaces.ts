import * as T from "three";
import type { SceneSpec } from "../spec";
import { createRegolithDetail, createStoneTexture } from "../marsDome/textures";
import { mulberry32 } from "../marsDome/noise";

function deckTexture(size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const rand = mulberry32(43);
  ctx.fillStyle = "#eff3fa";
  ctx.fillRect(0, 0, size, size);
  ctx.scale(size / 256, size / 256);
  ctx.strokeStyle = "#838e9d";
  ctx.lineWidth = 1.4;
  ctx.strokeRect(0, 0, 256, 256);
  ctx.strokeStyle = "#ffffff";
  ctx.strokeRect(2, 2, 252, 252);
  ctx.fillStyle = "#bfc4cf";
  for (const x of [9, 247])
    for (const y of [9, 247]) {
      ctx.beginPath();
      ctx.arc(x, y, 1.7, 0, 2 * Math.PI);
      ctx.fill();
    }
  ctx.fillStyle = "rgba(0,20,50,.08)";
  for (let i = 0; i < 5000; i++) ctx.fillRect(rand() * 256, rand() * 256, 1.2, 1);
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.repeat.set(12, 12);
  return tex;
}

type Surface = Omit<Partial<SceneSpec["materials"][number]>, "id" | "color"> & { color: string };

// Three.js 的几何校验也在 Node 中执行。只在真正挂载 WebGL 视图时分配贴图。
export class SurfaceLibrary {
  private maps = new Map<string, T.Texture>();
  private glass = new Set<T.MeshPhysicalMaterial>();
  constructor(private detail: "none" | "standard" | "high") {}

  private texture(finish: Surface["finish"]) {
    if (this.detail === "none" || !finish) return null;
    const size = this.detail === "high" ? 512 : 256;
    if (!this.maps.has(finish)) {
      const tex =
        finish === "tile"
          ? deckTexture(size)
          : finish === "stone"
            ? createStoneTexture("#f5f5f5", size)
            : finish === "natural"
              ? createRegolithDetail(size)
              : null;
      if (!tex) return null;
      tex.anisotropy = this.detail === "high" ? 8 : 2;
      this.maps.set(finish, tex);
    }
    return this.maps.get(finish)!;
  }

  make(s: Surface) {
    if (s.finish === "glass") {
      const high = this.detail === "high";
      const glass = new T.MeshPhysicalMaterial({
        color: s.color,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        roughness: 0.075,
        metalness: 0,
        ior: s.ior ?? 1.45,
        opacity: s.opacity ?? 0.14,
        clearcoat: high ? 1 : 0,
        clearcoatRoughness: 0.06,
        envMapIntensity: high ? 1.8 : 1,
      });
      glass.forceSinglePass = true;
      glass.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
          float rim = pow(max(0., 1.0 - abs(dot(normalize(vViewPosition), normal))), 3.0);
          diffuseColor.a = min(1., diffuseColor.a + 0.52 * rim);
          outgoingLight += diffuseColor.rgb * (0.07 + rim * 0.36);
          #include <opaque_fragment>
        `,
        );
      };
      this.glass.add(glass);
      return glass;
    }
    const metal = s.finish === "metal";
    const lit = s.finish === "glow";
    return new T.MeshStandardMaterial({
      color: s.color,
      map: this.texture(s.finish),
      roughness: metal ? Math.min(s.roughness ?? 0.28, 0.39) : (s.roughness ?? 0.78),
      metalness: metal ? Math.max(s.metalness ?? 0, 0.45) : (s.metalness ?? 0),
      emissive: lit && (!s.emissive || s.emissive === "#000000") ? s.color : (s.emissive ?? "#000000"),
      emissiveIntensity: s.emissiveIntensity ?? (lit ? 1.5 : 1),
      side: T.DoubleSide,
    });
  }

  reduce() {
    for (const mat of this.glass) {
      mat.clearcoat = 0;
      mat.envMapIntensity = 1;
      mat.needsUpdate = true;
    }
    for (const tex of this.maps.values()) {
      tex.anisotropy = 1;
      tex.needsUpdate = true;
    }
  }

  dispose() {
    this.maps.forEach((t) => t.dispose());
    this.maps.clear();
    this.glass.clear();
  }
}
