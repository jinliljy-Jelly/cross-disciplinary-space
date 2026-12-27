import * as T from "three";

// 线与光点只提示关联，不参与鼠标拾取，也不遮挡后面的纸片。
export function makeTrails(group: T.Group) {
  const glow = document.createElement("canvas");
  glow.width = glow.height = 32;
  const c = glow.getContext("2d")!;
  const gradient = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, "#fffef4");
  gradient.addColorStop(0.18, "#fff3ca");
  gradient.addColorStop(0.35, "#ffdf9866");
  gradient.addColorStop(1, "#ffd99500");
  c.fillStyle = gradient;
  c.fillRect(0, 0, 32, 32);
  const texture = new T.CanvasTexture(glow);
  texture.colorSpace = T.SRGBColorSpace;
  const steps = 24;
  const trails = Array.from({ length: 5 }, () => {
    const geometry = new T.BufferGeometry();
    const vertices = new T.BufferAttribute(new Float32Array((steps + 1) * 3), 3);
    geometry.setAttribute("position", vertices);
    const line = new T.Line(geometry, new T.LineBasicMaterial({
      color: 0xffedc5, transparent: true, depthWrite: false, toneMapped: false,
    }));
    line.frustumCulled = false;
    line.raycast = () => {};
    group.add(line);
    return line;
  });
  const dots = new T.BufferAttribute(new Float32Array(12 * 6 * 3), 3);
  const points = new T.Points(
    new T.BufferGeometry().setAttribute("position", dots),
    new T.PointsMaterial({ map: texture, size: 0.14, transparent: true, toneMapped: false, depthWrite: false }),
  );
  points.frustumCulled = false;
  points.raycast = () => {};
  group.add(points);
  const curve = new T.QuadraticBezierCurve3();
  const tmp = new T.Vector3();
  let lines = 0, count = 0;
  return {
    sparkle(center: T.Vector3, radius: number, phase: number) {
      for (let i = 0; i < 4; i++) {
        const angle = phase + i * 4.7;
        dots.setXYZ(count++, center.x + radius * Math.cos(angle),
          center.y + radius * 0.67 * Math.sin(angle), center.z + Math.sin(2 * angle) * 0.2);
      }
    },
    link(a: T.Vector3, b: T.Vector3, opacity: number, progress: number, phase: number) {
      if (lines >= trails.length) return;
      const line = trails[lines++];
      curve.v0.copy(a);
      curve.v2.copy(b);
      curve.v1.lerpVectors(a, b, 0.5);
      curve.v1.y += lines % 2 ? 0.52 : -0.46;
      curve.v1.z += 0.54;
      const vertices = line.geometry.attributes.position;
      for (let i = 0; i <= steps; i++) {
        curve.getPoint(i / steps, tmp);
        vertices.setXYZ(i, tmp.x, tmp.y, tmp.z);
      }
      line.geometry.setDrawRange(0, Math.floor(progress * steps) + 1);
      vertices.needsUpdate = true;
      line.material.opacity = opacity;
      curve.getPoint((phase % 1) * progress, tmp);
      dots.setXYZ(count++, tmp.x, tmp.y, tmp.z);
    },
    finish(opacity: number) {
      for (let i = 0; i < trails.length; i++) trails[i].visible = i < lines;
      points.material.opacity = opacity;
      dots.needsUpdate = true;
      points.geometry.setDrawRange(0, count);
      lines = count = 0;
    },
    dispose() {
      texture.dispose();
      for (const object of [...trails, points]) {
        object.geometry.dispose();
        object.material.dispose();
        object.removeFromParent();
      }
    },
  };
}
