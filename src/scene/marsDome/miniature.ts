import * as THREE from "three";
import { DISCUSSION_STAGE_DATA } from "./stage";

// 只缩放建筑本体。地形、远景设施、种植和讨论区物品均在 dome.group 之外。
export function createMarsMiniature(dome: {
  group: THREE.Group;
  baseWall: THREE.Mesh<THREE.CylinderGeometry>;
  bottomY: number;
}) {
  const root = new THREE.Group();
  root.name = "mars-base-miniature";
  const { top, topY } = DISCUSSION_STAGE_DATA.table;
  const { radiusBottom, height } = dome.baseWall.geometry.parameters;
  const scale = top.size[2] * 0.46 / radiusBottom;
  root.scale.setScalar(scale);
  root.position.set(top.position[0], topY - dome.bottomY * scale, top.position[2]);

  // 环梁共享 drawRange，钢架共用动态实例缓冲。仅加粗杆件截面，便于拍摄时辨认。
  const pairs = dome.group.children.map((source) => {
    let copy: THREE.Object3D;
    if (source instanceof THREE.InstancedMesh) {
      const geo = source.geometry instanceof THREE.BoxGeometry
        ? new THREE.BoxGeometry(1.8, 1, 1.8)
        : new THREE.SphereGeometry(1.2, 6, 4);
      const mesh = new THREE.InstancedMesh(geo, source.material, 0);
      mesh.instanceMatrix = source.instanceMatrix;
      mesh.instanceColor = source.instanceColor;
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      copy = mesh;
    } else {
      copy = source.clone();
      copy.castShadow = source === dome.baseWall;
      copy.receiveShadow = false;
    }
    root.add(copy);
    return { source, copy };
  });

  // 镂空处也能稳定悬停，拾取高度随施工变化，避免逐个检测上千个实例。
  const target = new THREE.Mesh(
    new THREE.SphereGeometry(radiusBottom, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  root.add(target);
  let glass: THREE.Group | undefined;
  return {
    root,
    syncFrame(frontY: number) {
      target.scale.y = frontY / radiusBottom;
      for (const { source, copy } of pairs) {
        copy.visible = source.visible;
        if (source === dome.baseWall) {
          // 外墙落到下沉地板的最低点，模型直接接触桌面。
          copy.position.y = dome.bottomY;
          copy.scale.y = (height + source.position.y - dome.bottomY) / height;
        } else if (source instanceof THREE.InstancedMesh && copy instanceof THREE.InstancedMesh) {
          copy.count = source.count;
        } else {
          copy.position.copy(source.position);
          copy.scale.copy(source.scale);
        }
      }
    },
    syncGlass(layer: THREE.Group) {
      if (!glass) {
        glass = layer.clone();
        root.add(glass);
      }
      // 共享玻璃材质，透光率和颜色直接使用大穹顶的同一组 uniform。
      glass.visible = layer.visible;
    },
  };
}
