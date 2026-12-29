import * as T from "three";

export const up = new T.Vector3(0, 1, 0);
export const tau = Math.PI * 2;
export const xyz = (x: number, y: number, z: number) => new T.Vector3(x, y, z);

// 同一批次仅产生一个绘制对象。杆件、灯带和分支都按实际端点定向。
export class Batch {
  private matrices: T.Matrix4[] = [];
  constructor(
    private geometry: T.BufferGeometry,
    private material: T.Material,
  ) {}

  place(center: T.Vector3, scale: T.Vector3, rotation = new T.Quaternion()) {
    this.matrices.push(new T.Matrix4().compose(center, rotation, scale));
  }

  connect(a: T.Vector3, b: T.Vector3, width: number, depth = width) {
    const line = b.clone().sub(a);
    const length = line.length();
    if (length < 1e-5) return;
    const direction = line.normalize();
    const rotation = new T.Quaternion();
    if (width !== depth && Math.abs(direction.y) < 1e-6)
      rotation.setFromRotationMatrix(
        new T.Matrix4().makeBasis(direction.clone().cross(up), direction, up),
      );
    else rotation.setFromUnitVectors(up, direction);
    this.place(a.clone().lerp(b, 0.5), xyz(width, length + 0.012, depth), rotation);
  }

  addTo(parent: T.Group, shadows = false) {
    if (!this.matrices.length) {
      this.geometry.dispose();
      return;
    }
    const mesh = new T.InstancedMesh(this.geometry, this.material, this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.computeBoundingSphere();
    parent.add(mesh);
    return mesh;
  }
}
