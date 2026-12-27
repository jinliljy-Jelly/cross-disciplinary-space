import * as T from "three";
import { drawIdea } from "./art";
import type { Inspiration } from "./content";

// 一张轻弯的描图纸，所有图共用顶点。折边随镜头转动仍有轮廓。
export function paperGeometry() {
  const geometry = new T.PlaneGeometry(1, 430 / 640, 24, 8);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setZ(i, 0.28 * x * x + 0.15 * x * y + 0.013 * Math.sin(9 * x + 3 * y));
  }
  geometry.computeVertexNormals();
  return geometry;
}

function photoCutout(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 430;
  const c = canvas.getContext("2d")!;
  const height = Math.min(405, 624 * image.naturalHeight / image.naturalWidth);
  c.translate(320, 215);
  c.beginPath();
  for (let i = 0; i < 180; i++) {
    const angle = i * Math.PI / 90;
    const edge = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.47);
    c.lineTo(305 * edge(Math.cos(angle)) + 4 * Math.sin(i * 12),
      height * 0.48 * edge(Math.sin(angle)) + 4 * Math.cos(i * 8) + 5 * Math.sin(i * 0.38));
  }
  c.closePath();
  c.save();
  c.clip();
  c.drawImage(image, -312, -height / 2, 624, height);
  c.restore();
  c.strokeStyle = "#fff5e1";
  c.lineWidth = 4;
  c.stroke();
  return canvas;
}

// 仅在创建贴图时读一次低分辨率蒙版。射线可穿过撕纸边缘和透明留白。
function hitMask(canvas: HTMLCanvasElement) {
  const small = document.createElement("canvas");
  small.width = 96;
  small.height = 64;
  const c = small.getContext("2d")!;
  c.drawImage(canvas, 0, 0, 96, 64);
  return c.getImageData(0, 0, 96, 64).data;
}

export function makePaper(idea: Inspiration, geometry: T.PlaneGeometry) {
  const sketch = drawIdea(idea);
  const map = new T.CanvasTexture(sketch);
  map.colorSpace = T.SRGBColorSpace;
  let mask = hitMask(sketch);
  const material = new T.MeshBasicMaterial({
    map, transparent: true, opacity: 0, alphaTest: 0.02, depthWrite: false,
    side: T.DoubleSide, toneMapped: false, fog: false,
  });
  material.forceSinglePass = true;
  const mesh = new T.Mesh(geometry, material);
  mesh.name = "idea:" + idea.id;
  mesh.userData.ideaId = idea.id;
  const hits: T.Intersection[] = [];
  mesh.raycast = (ray, results) => {
    if (!mesh.visible || material.opacity < 0.25) return;
    hits.length = 0;
    T.Mesh.prototype.raycast.call(mesh, ray, hits);
    for (const h of hits) {
      if (!h.uv) continue;
      const u = map.repeat.x < 0 ? 1 - h.uv.x : h.uv.x;
      const i = Math.min(95, Math.floor(u * 96)) + Math.min(63, Math.floor((1 - h.uv.y) * 64)) * 96;
      if (mask[i * 4 + 3] > 30) results.push(h);
    }
  };
  // 仅加载随应用发布的图片。失败时保留已经绘好的示意图。
  const photo = idea.photo ? new Image() : null;
  if (photo && idea.photo) {
    photo.onload = () => {
      const canvas = photoCutout(photo);
      mask = hitMask(canvas);
      map.image = canvas;
      map.needsUpdate = true;
    };
    photo.src = import.meta.env.BASE_URL + idea.photo;
  }
  return {
    mesh,
    map,
    dispose() {
      if (photo) photo.onload = null;
      mesh.removeFromParent();
      map.dispose();
      material.dispose();
    },
  };
}
