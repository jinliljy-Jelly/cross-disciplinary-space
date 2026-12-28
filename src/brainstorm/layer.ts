import * as T from "three";
import type { Member } from "../contracts";
import type { StageSeat } from "../scene/marsDome/stage";
import type { Inspiration } from "./content";
import { makePaper, paperGeometry } from "./paper";
import { makeTrails } from "./trails";
import type { Brainstorm } from "./useBrainstorm";

// 候选位置多于展示上限。落位后保持世界坐标，转动视角时能看见纸页之间的纵深。
const highRear = [-3.12, 4.63, -1.85, 1.78, 0.21, 0.11];
const sharedPlaces = [
  // x, y, z, 宽度, 横向转角, 纸页倾角
  // 前排人物身侧与斜后方
  [-4.08, 1.21,  2.66, 1.24,  0.69, -0.19],
  [ 4.38, 1.52,  2.04, 1.37, -0.56,  0.14],
  highRear,
  [-5.38, 2.44, -1.77, 1.66,  0.33,  0.13],
  [ 5.14, 3.48, -1.32, 1.55, -0.44, -0.15],
  // 前后排之间留给窄幅便签
  [-3.05, 1.62,  0.98, 0.75, -0.38,  0.14],
  [ 3.16, 1.69, -0.52, 0.80,  0.48, -0.11],
  // 桌沿前方与后排之间，避开桌上的项目模型
  [-1.76, 1.27,  3.48, 1.08,  0.38,  0.09],
  [ 1.86, 1.10,  2.56, 1.14, -0.28, -0.17],
  [ 0.08, 2.61, -1.85, 1.42, -0.19,  0.08],
  [ 0.03, 0.69,  4.42, 0.98,  0.30, -0.09],
  // 宽屏的两翼及少量高位备选
  [-5.68, 1.91,  1.44, 1.25,  0.74,  0.11],
  [ 5.84, 1.13,  1.25, 1.40, -0.62, -0.12],
  [-3.38, 3.09, -0.31, 1.47,  0.27, -0.10],
  [ 3.46, 3.37, -1.56, 1.65, -0.24,  0.16],
  [-1.82, 3.39,  1.63, 1.12, -0.36,  0.13],
  [ 1.98, 3.12,  0.39, 1.23,  0.42, -0.13],
];

type Fragment = ReturnType<typeof makePaper> & {
  idea: Inspiration;
  place: number;
  start: T.Vector3;
  end: T.Vector3;
  age: number;
  phase: number;
  depth: number;
  focus: number;
  rank: number;
  visibility: number;
};

const clamp = T.MathUtils.clamp;
const smooth = T.MathUtils.smoothstep;

export function createBrainstormLayer(scene: T.Scene, camera: T.PerspectiveCamera,
  seats: StageSeat[], slots: (Member | null)[], canvas: HTMLCanvasElement, tooltip: HTMLElement) {
  const group = new T.Group();
  group.name = "brainstorm";
  scene.add(group);
  const geometry = paperGeometry();
  const trails = makeTrails(group);
  const fragments = new Map<string, Fragment>();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const heads = seats.map((seat) => {
    const head = new T.Vector3(...seat.position);
    head.y += seat.targetHeight * seat.scale;
    return head;
  });
  // 剧本舷窗的候选点跟随发言人座位，落位后仍使用世界坐标。
  const places = [...sharedPlaces, ...heads.flatMap(head => [1, -1].map(side =>
    [head.x + side * 1.05, head.y - 0.78, head.z + 0.95, 1.04, -side * 0.12, side * 0.06]))];
  const faces = heads.map(() => new T.Vector3());
  const faceSizes = new Float32Array(heads.length);
  const projected = new T.Vector3(), front = new T.Vector3(), normal = new T.Vector3();
  const rotation = new T.Quaternion(), billboard = new T.Quaternion();
  const euler = new T.Euler();
  let feed: Inspiration[] | undefined;
  let limit = 0, context = "", fade = 1, hoverTime = 0;
  let hovered: Fragment | undefined;

  function hover(id?: string) {
    const next = id ? fragments.get(id) : undefined;
    if (next === hovered) return;
    hovered = next;
    hoverTime = 0;
    tooltip.hidden = true;
    canvas.style.cursor = next ? "pointer" : "";
    if (next) tooltip.textContent = next.idea.title + (next.idea.demo ? " · 演示" : "");
  }

  function clear() {
    hover();
    for (const f of fragments.values()) f.dispose();
    fragments.clear();
  }

  function overlapsPanel(p: T.Vector3, radius: number, bounds: DOMRect, panels: DOMRect[]) {
    const x = bounds.left + (p.x + 1) * bounds.width / 2;
    const y = bounds.top + (1 - p.y) * bounds.height / 2;
    return panels.some((box) => x + radius > box.left && x - radius < box.right &&
      y + radius * 0.65 > box.top && y - radius * 0.65 < box.bottom);
  }

  function coversFace(p: T.Vector3, r: number) {
    // 忽略纸张的透明边角，避免夹在两人之间的便签随轻微漂浮反复变暗。
    return faces.some((face, i) => {
      if (!slots[i] || face.z >= 1) return false;
      const dx = (face.x - p.x) * camera.aspect / (r * 0.8 + faceSizes[i]);
      const dy = (face.y - p.y) / (r * 0.6 + faceSizes[i]);
      return dx * dx + dy * dy < 1;
    });
  }

  function choosePlace(head: T.Vector3, memberId: string, fixedHeight: number, bounds: DOMRect, panels: DOMRect[], nearSeat: number) {
    // 使用最终落点而非飞入中的位置，避免同一批灵感落在相同的视线上。
    const occupied = Array.from(fragments.values(), (f) => ({
      place: f.place, end: f.end, memberId: f.idea.memberId, point: f.end.clone().project(camera),
      radius: places[f.place][3] * camera.projectionMatrix.elements[5] /
        (2 * Math.max(1, camera.position.distanceTo(f.end))),
    }));
    let best = 0, cost = Infinity;
    for (let i = 0; i < places.length; i++) {
      if (i >= sharedPlaces.length && Math.floor((i - sharedPlaces.length) / 2) !== nearSeat) continue;
      if (occupied.some((f) => f.place === i)) continue;
      const [x, baseY, z, width] = places[i];
      const y = fixedHeight || baseY;
      projected.set(x, y, z).project(camera);
      const radius = width * bounds.height * camera.projectionMatrix.elements[5] /
        (4 * Math.max(1, camera.position.distanceTo(front.set(x, y, z))));
      const r = radius * 2 / bounds.height;
      let score = Math.abs(x - head.x) * 0.42 + Math.abs(z - head.z) * 0.16 +
        Math.abs(y - head.y * 0.64) * 0.48 + (y > head.y + 0.25 ? 2.8 : 0) +
        (coversFace(projected, r) ? 14 : 0) +
        (overlapsPanel(projected, radius, bounds, panels) ? 12 : 0) +
        (Math.abs(projected.x) + r / camera.aspect > 1 ||
          projected.y > 1 - (150 + radius) / bounds.height ||
          projected.y < -1 + (112 + radius) / bounds.height || Math.abs(projected.z) > 1 ? 18 : 0);
      // 优先填补左后方的高处空白，仍让位于人物、气泡和屏幕边界。
      if (nearSeat >= 0) {
        const face = faces[nearSeat];
        score += Math.hypot((projected.x - face.x) * camera.aspect, projected.y - face.y) * 8;
      } else if (places[i] === highRear) score -= 7;
      else if (z < -1 && y > head.y + 0.25) score -= 2.8;
      for (const other of occupied) {
        const dx = (other.point.x - projected.x) * camera.aspect;
        const dy = (other.point.y - projected.y) / 0.68;
        const gap = Math.hypot(dx, dy) - r - other.radius;
        score += Math.max(0, 0.07 - gap) * 26;
        if (nearSeat >= 0) continue; // 保留遮挡检查，不把舷窗推离发言人。
        // 即使高度错开，也优先让纸页在桌面所在的水平面上分散。
        const spacing = Math.hypot(x - other.end.x, z - other.end.z);
        score += Math.max(0, 2.5 - spacing) * 1.15;
        if (other.memberId !== memberId) continue;
        // 同一位发言人的纸片优先分列左右，错开前后景。
        if ((other.end.x - head.x) * (x - head.x) > 0) score += 1.7;
        if (Math.abs(other.end.z - z) < 1.6) score += 1.35;
      }
      if (score < cost) { best = i; cost = score; }
    }
    return best;
  }

  function sync(state: Brainstorm, max: number, bounds: DOMRect, panels: DOMRect[]) {
    if (context !== state.context) {
      clear();
      context = state.context;
    }
    feed = state.ideas;
    limit = max;
    const visible = feed.slice(0, max);
    // 详情使用点击时的快照。保留其原纸片，腾出下一个最旧的位置。
    const selected = state.selected;
    if (selected) {
      const index = visible.findIndex((i) => i.id === selected.id);
      if (index >= 0) visible[index] = selected;
      else visible.splice(max - 1, 1, selected);
    }
    for (const [id, f] of fragments) {
      const next = visible.find((item) => item.id === id);
      // 同一资料再次被引用时更新摘录和发言人，不能复用印有不同原话的贴图。
      if (next && f.idea.memberId === next.memberId && f.idea.quote === next.quote &&
          f.idea.body === next.body && f.idea.demo === next.demo) continue;
      if (f === hovered) hover();
      f.dispose();
      fragments.delete(id);
    }
    let stagger = 0;
    for (const [rank, idea] of visible.entries()) {
      const previous = fragments.get(idea.id);
      if (previous) {
        previous.rank = rank;
        previous.idea = idea;
        continue;
      }
      const index = slots.findIndex((m) => m?.id === idea.memberId);
      const head = heads[index] ?? heads[0];
      const nearSeat = state.scripted && idea.id === "card/window" ? index : -1;
      // 自由讨论仍让舷窗与圆桌插图共用悬浮基准。
      const fixedHeight = nearSeat < 0 && idea.art === "window"
        ? Array.from(fragments.values()).find((f) => f.idea.art === "people")?.end.y ?? highRear[1]
        : 0;
      const place = choosePlace(head, idea.memberId, fixedHeight, bounds, panels, nearSeat);
      const [x, y, z] = places[place];
      const start = head.clone();
      start.x += x < start.x ? -0.67 : 0.67;
      start.y -= 0.96;
      start.z += (z - start.z) * 0.14;
      const paper = makePaper(idea, geometry);
      group.add(paper.mesh);
      fragments.set(idea.id, {
        ...paper, idea, rank, place, start, end: new T.Vector3(x, fixedHeight || y, z),
        age: -stagger, phase: place * 2.4, depth: 0, focus: 0, visibility: 1,
      });
      stagger += idea.demo ? 0.34 : 0.14;
    }
  }

  function showTitle(bounds: DOMRect, radius: number, panels: DOMRect[]) {
    tooltip.hidden = false;
    const margin = tooltip.offsetWidth / 2 + 8;
    const x = (projected.x + 1) * bounds.width / 2;
    const y = (1 - projected.y) * bounds.height / 2;
    const left = clamp(x, margin, bounds.width - margin);
    const below = y + radius * 0.7 + 6;
    const crowded = below > bounds.height - 44 || panels.some((box) =>
      left + bounds.left + margin > box.left && left + bounds.left - margin < box.right &&
      below + bounds.top + 32 > box.top && below + bounds.top < box.bottom);
    tooltip.style.left = left + "px";
    tooltip.style.top = clamp(crowded ? y - radius * 0.7 - 38 : below, 8, bounds.height - 44) + "px";
  }

  let selected: Inspiration | undefined;
  function update(state: Brainstorm, dt: number, bounds: DOMRect, panels: DOMRect[],
    constructing: boolean, reducedQuality: boolean) {
    const still = reducedMotion.matches;
    // 剧本分批追加 12 片。画质降级时仍保留已经入场的纸片，仅关闭粒子效果。
    const max = !state.scripted && (reducedQuality || bounds.width < 650) ? 6 : 12;
    const scale = camera.projectionMatrix.elements[5];
    for (let i = 0; i < faces.length; i++) {
      faces[i].copy(heads[i]);
      faces[i].y -= 0.53;
      faces[i].applyMatrix4(camera.matrixWorldInverse);
      faceSizes[i] = scale * 0.5 / Math.max(0.1, -faces[i].z);
      faces[i].applyMatrix4(camera.projectionMatrix);
    }
    if (!state.enabled) {
      hover();
      fade = still ? 0 : Math.max(0, fade - dt / 0.6);
      if (!fade) return false;
    } else {
      fade = Math.min(1, fade + dt * 3);
      if (feed !== state.ideas || max !== limit || selected !== state.selected || context !== state.context) {
        selected = state.selected;
        sync(state, max, bounds, panels);
      }
    }
    if (hovered) hoverTime += dt;
    const focused = hoverTime >= 0.18 ? hovered : undefined;
    for (const f of fragments.values()) {
      const { mesh, map, end, start, place, rank } = f;
      const [, , , width, yaw, tilt] = places[place];
      const active = f === focused;
      const panel = selected?.id === f.idea.id ? state.panelRef.current : null;
      const moving = !still && !panel && f !== hovered && !state.paused;
      if (moving) f.age += dt;
      if (still) f.age = Math.max(2, f.age);
      if (moving) f.phase += dt * (0.71 + place % 5 * 0.115);
      f.focus = still ? Number(active) : T.MathUtils.damp(f.focus, Number(active), 12, dt);
      const target = f.idea.demo ? 0.12 : clamp((rank - 1) / 9, 0, 1);
      if (moving || still) f.depth = still ? target : T.MathUtils.damp(f.depth, target, 2, dt);
      const travel = smooth(f.age, 0, 1.72);
      const reveal = smooth(f.age, 0.18, 1.14);
      mesh.position.lerpVectors(start, end, travel);
      const arc = Math.sin(travel * Math.PI);
      mesh.position.y += 0.13 * arc + 0.052 * Math.sin(f.phase);
      mesh.position.x += Math.sign(end.x - start.x) * 0.24 * arc + 0.04 * Math.cos(f.phase * 0.78);
      mesh.position.z += Math.sign(end.z - start.z) * 0.48 * arc - 0.62 * f.depth +
        0.09 * Math.sin(f.phase * 0.8);
      const size = width * (0.14 + 0.86 * reveal) * (1 + 0.08 * f.focus - 0.14 * f.depth);
      mesh.scale.setScalar(size);
      rotation.setFromEuler(euler.set(0.06 * Math.sin(f.phase), yaw + 0.54 * (1 - travel),
        tilt + 0.033 * Math.sin(f.phase * 0.9)));
      front.subVectors(camera.position, mesh.position);
      const back = normal.set(0, 0, 1).applyQuaternion(rotation).dot(front) < 0;
      // 从背面看时反向映射，保持笔记可读，不改变纸片本身的朝向。
      map.repeat.x = back ? -1 : 1;
      map.offset.x = back ? 1 : 0;
      billboard.copy(camera.quaternion);
      if (back) billboard.multiply(rotationY);
      mesh.quaternion.copy(rotation).slerp(billboard, 0.6 * f.focus);

      projected.copy(mesh.position).project(camera);
      if (panel) {
        // 详情替代原碎片，跟随相机投影。内容展开时重新约束窗口边界。
        mesh.visible = false;
        // 舷窗与发言气泡共用上边缘，气泡收起后靠发言人右肩。
        const seat = state.scripted && f.idea.id === "card/window"
          ? slots.findIndex(m => m?.id === f.idea.memberId) : -1;
        panel.classList.toggle("window-preview", seat >= 0);
        const w = panel.offsetWidth, h = panel.offsetHeight;
        let left = (1 + projected.x) * bounds.width / 2 - w / 2;
        let top = (1 - projected.y) * bounds.height / 2 - h / 2;
        if (seat >= 0) {
          f.age = Math.max(f.age, 1.72); // 收起时直接回到肩旁，避免再次飞入。
          const face = faces[seat];
          const cx = (1 + face.x) * bounds.width / 2;
          const gap = faceSizes[seat] * bounds.height / 2 + 4;
          const bubble = panel.parentElement?.querySelector<HTMLElement>(".speech-" + seat);
          const box = bubble && bubble.style.visibility !== "hidden" ? bubble.getBoundingClientRect() : null;
          // 气泡矩形是视口坐标，详情位移相对场景容器。
          left = box ? box.right - bounds.left + 12 : cx + gap;
          top = box ? box.top - bounds.top : (1 - face.y) * bounds.height / 2 - gap - 12;
        }
        const x = clamp(left, 12, bounds.width - w - 12);
        const y = clamp(top, 12, bounds.height - h - 12);
        panel.style.transform = seat >= 0 ? `translate(${x}px, ${y}px)`
          : `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        panel.style.visibility = "visible";
        continue;
      }
      const r = size * scale / (2 * Math.max(1, front.length()));
      const overFace = coversFace(projected, r);
      const radius = r * bounds.height / 2;
      const behindPanel = panels.length && overlapsPanel(projected, radius, bounds, panels);
      const dim = overFace ? 0.11 : behindPanel ? 0.43 : (constructing && Math.abs(projected.x) < 0.68) ? 0.24 : 1;
      f.visibility = still ? dim : T.MathUtils.damp(f.visibility, dim, 9, dt);
      mesh.material.opacity = fade * reveal * f.visibility * (0.88 + 0.12 * f.focus - f.depth * 0.32);
      mesh.material.color.setRGB(1 + f.focus * 0.2, 1 + f.focus * 0.14, 1 + f.focus * 0.07);
      mesh.visible = mesh.material.opacity > 0.015 && projected.z < 1;
      if (active) {
        if (!mesh.visible || overFace) hover();
        else showTitle(bounds, radius, panels);
      }
      if (!reducedQuality && f.age >= 0 && f.visibility > 0.4) {
        trails.sparkle(mesh.position, size * 0.57, f.phase * 0.46);
      }
    }
    for (const f of fragments.values()) {
      if (!f.mesh.visible || f.age < 0.55) continue;
      let near: Fragment | undefined;
      let distance = 14;
      for (const other of fragments.values()) {
        if (other.rank >= f.rank || !other.mesh.visible || other.age < 0.55) continue;
        if (f.idea.memberId !== other.idea.memberId && !f.idea.demo && f.idea.art !== other.idea.art) continue;
        const d = other.mesh.position.distanceToSquared(f.mesh.position);
        if (d < distance) { distance = d; near = other; }
      }
      if (!near) continue;
      const strength = Math.min(f.mesh.material.opacity, near.mesh.material.opacity);
      trails.link(f.mesh.position, near.mesh.position,
        strength * (focused === near || focused === f ? 0.95 : 0.46),
        smooth(Math.min(f.age, near.age), 0.55, 1.48), f.phase * 0.12);
    }
    trails.finish(fade * (constructing ? 0.25 : 0.85));
    return true;
  }

  return {
    update, hover,
    get(id: string) { return fragments.get(id)?.idea; },
    dispose() {
      clear();
      trails.dispose();
      geometry.dispose();
      group.removeFromParent();
    },
  };
}

const rotationY = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI);
